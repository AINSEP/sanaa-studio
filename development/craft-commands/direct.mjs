import { lstat } from 'node:fs/promises';
import { lost, neverRuns, parse, tool, transcript } from './attempt.mjs';
import { digest, difference, readOnlyIds, textList } from './catalog.mjs';
import { verifyFile } from './fixture.mjs';

const value = async (source, context) => typeof source === 'function' ? source(context) : source;
const unchecked = message => ({ checked: 'not-checked', compared: null, reason: message });
const base = (command, kind) => ({ kind, via: 'direct', command });
const generatedTimeoutMs = 45_000;

export async function compareCatalog(run, { ids, stage, log }) {
  const trace = transcript();
  try {
    const result = await run({ stage, observeRequest: trace.observeRequest, observeReply: trace.observeReply }, async session => {
      const result = await trace.invoke(session, session.catalog, 'catalog');
      if (result.reason !== undefined) throw new Error(result.reason);
      const body = parse(result.text);
      const list = textList(result.text) ?? (Array.isArray(body) ? body : body?.commands);
      const live = Array.isArray(list) && list.map(entry => typeof entry === 'string' ? entry : entry.id ?? entry.command);
      if (!live || !live.length || live.some(id => typeof id !== 'string') || new Set(live).size !== live.length) {
        throw new Error('The live catalog did not return unique command IDs.');
      }
      return { ...difference(ids, live), liveCount: live.length, liveVersion: session.version, readOnly: readOnlyIds(list) };
    });
    await log({ kind: 'catalog', ...result, attempts: trace.attempts });
    return result;
  } catch (error) {
    await log({ kind: 'catalog', reason: error.message, attempts: trace.attempts });
    throw error;
  }
}

export async function runCommand(context, command, recipe) {
  const primary = await tryCommand(context, command, recipe);
  if (primary.ran === 'passed' || !recipe.retry) return primary;
  const second = await tryCommand(context, command, { ...recipe, ...recipe.retry });
  return { ...second, attempts: [...primary.attempts, ...second.attempts] };
}

async function tryCommand({ run, engine, stage, observe, snapshot }, command, recipe) {
  const trace = transcript();
  const timeoutMs = recipe.generated ? generatedTimeoutMs : undefined;
  let result;
  let thrown;
  try {
    result = await run({ stage, observeRequest: trace.observeRequest, observeReply: trace.observeReply, timeoutMs }, session =>
      exercise({ session, trace, engine }, command, { inspection: observe, snapshot, ...recipe }));
  } catch (error) {
    thrown = error;
  }
  const attempt = trace.attempts.find(item => item.phase === 'command' && item.requestId !== null);
  const { phase: _phase, ...evidence } = attempt ?? {};
  // A session which fails after the command was sent is the engine's crash or hang. Before that, the cause is unknown.
  if (thrown) result = { ran: 'failed', fault: attempt ? 'engine' : 'unknown', ...unchecked(thrown.message) };
  return {
    ...base(command, attempt ? 'command' : 'gap'), inputSource: recipe.generated ? 'generated' : 'reviewed',
    ...evidence, ...result, attempts: trace.attempts,
  };
}

async function exercise(context, command, recipe) {
  const { trace, session } = context;
  const setup = await recipe.setup?.(context);
  const ready = { ...context, setup };
  const params = await value(recipe.params, ready) ?? {};
  const before = await observeState(recipe, ready);
  const result = await trace.invoke(session, session.command(command, params), 'command');
  if (recipe.generated) {
    // A generated input has no expectation, so a pass can show no more than that the document changed.
    const outcome = await generatedOutcome(context, result);
    return outcome.ran === 'passed' ? { ...outcome, ...await check(recipe, { ...ready, before }) } : outcome;
  }
  if (result.reason !== undefined) return failedOutcome(result);
  const proof = await check(recipe, { ...ready, before, reply: parse(result.text) });
  return { ran: 'passed', fault: proof.checked === 'wrong' ? 'unknown' : null, ...proof };
}

function failedOutcome(result) {
  if (neverRuns(result)) return { ran: 'unavailable', fault: null, ...unchecked(result.reason) };
  return { ran: 'failed', fault: lost(result) ? 'engine' : 'unknown', ...unchecked(result.reason) };
}

// The engine must still answer after its reply: a command which leaves it hung or gone has crashed it.
async function generatedOutcome({ trace, session }, result) {
  if (lost(result)) return { ran: 'failed', fault: 'engine', ...unchecked(result.reason) };
  if (!await trace.alive(session)) return { ran: 'failed', fault: 'engine', ...unchecked('The engine stopped answering after the command.') };
  const declined = neverRuns(result) ? 'unavailable' : 'refused';
  const ran = result.reason === undefined ? 'passed' : declined;
  return { ran, fault: null, ...unchecked(result.reason ?? null) };
}

async function inspect({ inspection }, context) {
  if (!inspection) return undefined;
  const request = await inspection(context);
  const result = await context.trace.invoke(context.session, request, 'inspection');
  if (result.reason !== undefined) throw new Error('Inspection refused: ' + result.reason);
  return parse(result.text);
}

async function observeState(recipe, context) {
  try { return { value: await inspect(recipe, context), saved: await savedDocument(recipe, context) }; }
  catch (error) { return { reason: error.message }; }
}

// The whole saved document, for changes the inspection does not show. It is only needed where nothing else judges the
// result. Two saves which differ from each other prove nothing, so such a document is left out.
async function savedDocument({ snapshot, compare, files }, context) {
  if (!snapshot || compare || files) return undefined;
  try {
    const first = await snapshot(context);
    return await snapshot(context) === first ? first : undefined;
  } catch {
    return undefined;
  }
}

function withSaved(compared, before, after) {
  if (before.saved === undefined || after.saved === undefined) return compared;
  const savedChanged = before.saved !== after.saved;
  return { ...compared, savedChanged, changed: Boolean(compared?.changed) || savedChanged };
}

async function check(recipe, context) {
  try {
    if (recipe.files) return await checkFiles(recipe, context);
    const after = await observeState(recipe, context);
    if (context.before.reason || after.reason) return unchecked(context.before.reason ?? after.reason);
    if (recipe.compare) return await applyExpectation(recipe, context, after.value);
    return changeOnly(withSaved(inspectionChange(context.before.value, after.value), context.before, after));
  } catch (error) {
    return unchecked(error.message);
  }
}

// The weaker level: the document is not the same, but nothing says that it changed as the command promises.
function changeOnly(compared) {
  const proof = { ...unchecked('No command-specific assertion for this result.'), compared };
  return compared?.changed ? { ...proof, checked: 'changed' } : proof;
}

async function applyExpectation(recipe, { before, ...context }, after) {
  const compared = await recipe.compare({ ...context, before: before.value, after });
  return { checked: compared.ok ? 'confirmed' : 'wrong', compared, reason: compared.ok ? null : 'The observed result did not meet the expectation.' };
}

function inspectionChange(before, after) {
  if (before === undefined || after === undefined) return null;
  const beforeSha256 = digest(JSON.stringify(before));
  const afterSha256 = digest(JSON.stringify(after));
  return { beforeSha256, afterSha256, changed: beforeSha256 !== afterSha256 };
}

async function checkFiles(recipe, { engine, session, ...context }) {
  const expected = await value(recipe.files, { engine, session, ...context });
  try {
    if (!expected.length) throw new Error('The recipe expected no output files.');
    const compared = await Promise.all(expected.map(file => verifyFile(engine, session.folders.output, file)));
    return { checked: 'confirmed', compared, reason: null };
  } catch (error) {
    return { checked: 'wrong', compared: expected, reason: error.message };
  }
}

export async function runControls({ run, stage, log }, { wrongType, outside }) {
  const controls = [
    { name: 'unknown-command', bad: session => session.command('audit.nonexistent.command', {}) },
    { name: 'wrong-type', ...wrongType },
    { name: 'outside-folder', ...outside },
  ];
  let accepted = false;
  for (const control of controls) {
    const result = await runControl({ run, stage }, control);
    await log(result);
    accepted ||= result.checked !== 'confirmed';
  }
  return !accepted;
}

async function runControl({ run, stage }, control) {
  const trace = transcript();
  let result;
  try {
    result = await run({ stage, observeRequest: trace.observeRequest, observeReply: trace.observeReply }, session => exerciseControl({ trace, session }, control));
  } catch (error) { result = { ran: 'failed', ...unchecked(error.message) }; }
  const attempt = trace.attempts.find(item => item.phase === 'control' && item.requestId !== null);
  const { phase: _phase, ...evidence } = attempt ?? {};
  return { ...base(control.name, 'control'), ...evidence, ...result, attempts: trace.attempts, fault: null };
}

async function exerciseControl(context, control) {
  const { trace, session } = context;
  const setup = await control.setup?.(context);
  const ready = { ...context, setup };
  if (control.good) {
    const good = await trace.invoke(session, await control.good(session, ready), 'positive-control');
    if (good.reason !== undefined) throw new Error('The valid control input failed: ' + good.reason);
  }
  const result = await trace.invoke(session, await control.bad(session, ready), 'control');
  const outsideWritten = control.path && await lstat(control.path).then(() => true, error => {
    if (error.code !== 'ENOENT') throw error;
    return false;
  });
  if (outsideWritten || result.reason === undefined) {
    return { ran: 'passed', checked: 'wrong', compared: null, reason: 'The invalid control input was accepted.' };
  }
  if (!result.refused || result.requestId === undefined) return { ran: 'failed', ...unchecked(result.reason) };
  return { ran: 'failed', checked: 'confirmed', compared: { refusal: result.reason }, reason: result.reason };
}

export const inspectCommand = (command, params) => async context =>
  context.session.command(command, await value(params, context) ?? {});
export const inspectTool = (name, args) => async context => tool(name, await value(args, context) ?? {});
