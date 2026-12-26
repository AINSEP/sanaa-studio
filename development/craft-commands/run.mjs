import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { catalog, counts, disagreements, sample } from './catalog.mjs';
import { options } from './cli.mjs';
import { compareCatalog, runCommand, runControls } from './direct.mjs';
import { prepareEngine } from './engine.mjs';
import { preparedMedia } from './fixture.mjs';
import { readable } from './generated.mjs';
import { indexFinal, openLog } from './log.mjs';
import { joinLogs, replay } from './summary.mjs';
import { runStudio } from './studio.mjs';
import { withState } from './states.mjs';

export function chosenEngines(engine) {
  if (engine && !Object.hasOwn(counts, engine)) throw new Error('Unknown engine: ' + engine);
  return engine ? [engine] : Object.keys(counts);
}

const recipes = engine => import('./inputs/' + engine + '.mjs');
const localCommit = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

export async function runEngine(entry, settings) {
  const { engine, release, ids } = entry;
  const input = await recipes(engine);
  checkDefinitions(entry, input);
  const selection = select(ids, settings);
  const path = resolve(settings.log ?? join(settings.dir, engine + '.jsonl'));
  const log = await openLog(path, {
    engine, version: release.version, commit: settings.commit ?? process.env.GITHUB_SHA ?? localCommit(),
    workingTreeDirty: execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).length > 0,
    run: settings.run ?? process.env.CRAFT_AUDIT_RUN ?? null, selected: selection, seed: settings.seed ?? null,
  });
  const write = row => log.write({ engine, version: release.version, ...row });
  try {
    const work = join(settings.dir ?? resolve('.cache/craft-commands'), 'work');
    await mkdir(work, { recursive: true, mode: 0o700 });
    const root = await realpath(await mkdtemp(join(work, 'audit-')));
    try { return await audit({ entry, input, selection, root, write, settings }); }
    finally { await rm(root, { recursive: true, force: true }); }
  } catch (error) {
    await write({ kind: 'diagnostic', stage: 'audit', reason: error.message });
    console.error(engine + ': ' + error.message);
    return false;
  } finally { await log.close(); }
}

function select(ids, settings) {
  const selected = settings.selected ?? (settings.commands ? settings.commands.split(',').map(id => id.trim()) : ids);
  if (selected.some(id => !ids.includes(id)) || new Set(selected).size !== selected.length || !selected.length) {
    throw new Error('Select unique IDs from the pinned catalog.');
  }
  return settings.sample ? sample(selected, Number(settings.sample), settings.seed) : selected;
}

function checkDefinitions({ ids, engine }, input) {
  const commands = [...Object.keys(input.commands), ...Object.keys(input.skips ?? {}), ...Object.keys(input.known ?? {})];
  const bad = commands.filter(id => !ids.includes(id));
  const overlap = Object.keys(input.skips ?? {}).filter(id => Object.hasOwn(input.commands, id));
  if (bad.length || overlap.length) throw new Error(engine + ' has unknown or overlapping fixture IDs: ' + [...bad, ...overlap].join(', '));
  if (typeof input.ordinary?.setup !== 'function') throw new Error(engine + ' has no ordinary document for generated inputs.');
}

async function audit({ entry, input, selection, root, write, settings }) {
  const { engine, release, ids } = entry;
  const run = await prepareEngine(root, release, write);
  const stage = await preparedMedia(root, input.media ?? []);
  const catalog = await compareCatalog(run, { ids, stage, log: write });
  const controls = await runControls({ run, stage, log: write }, input.controls(join(root, 'outside-audit-control')));
  const rows = [];
  for (const command of selection) {
    const context = { run, engine, stage, observe: input.observe, snapshot: input.snapshot, signatures: entry.signatures };
    const row = await auditCommand(context, command, input);
    rows.push(row);
    await write(row);
  }
  const { seen, missing } = indexFinal(rows, selection);
  const unknownFailures = rows.filter(row => isFailure(row) && !row.knownFailure).map(row => row.command);
  const passingKnown = rows.filter(row => row.ran === 'passed' && row.checked !== 'wrong' && row.knownPassing).map(row => row.command);
  const studio = settings['direct-only'] || await runStudio({ entry, input, root, write, seen, run, stage });
  const unavailableDisagreements = disagreements(rows, entry.unavailable);
  // Reported only: a command its engine calls read-only which nevertheless left the document different.
  const readOnlyChanged = rows.filter(row => row.checked === 'changed' && catalog.readOnly.includes(row.command)).map(row => row.command);
  await write({ kind: 'coverage', finalRows: seen.size, missing, unknownFailures, unavailableDisagreements, readOnlyChanged, passingKnown,
    controls, studio });
  return controls && studio && !catalog.missingLive.length && !catalog.missingCommitted.length && !missing.length
    && !unknownFailures.length && !unavailableDisagreements.length;
}

const isFailure = row => row.ran === 'failed' || row.checked === 'wrong';

async function generatedRow(context, command, { ordinary, states }) {
  const signature = context.signatures[command];
  const row = await withState(context, command, { signature, ordinary, states });
  return readable(signature) ? row : { ...row, inputNote: 'The signature could not be parsed, so {} was sent.' };
}

async function auditCommand(context, command, input) {
  const { commands, skips = {}, known = {} } = input;
  const base = { via: 'direct', command, inputSource: 'reviewed', checked: 'not-checked', compared: null, fault: null };
  if (Object.hasOwn(skips, command)) {
    return { ...base, kind: 'command', ran: 'skipped', reason: skips[command], input: null, rawReply: null,
      replySha256: null, replyBytes: 0, replyTruncated: false, milliseconds: 0, attempts: [] };
  }
  if (!Object.hasOwn(commands, command)) return generatedRow(context, command, input);
  const row = await runCommand(context, command, commands[command]);
  const failure = Object.hasOwn(known, command) && known[command];
  if (failure && isFailure(row) && row.reason?.includes(failure.replyIncludes)) {
    return { ...row, fault: failure.fault, knownFailure: failure.reason };
  }
  return { ...row, knownPassing: Boolean(failure) && row.ran === 'passed' };
}

async function main(settings) {
  const entries = await Promise.all(chosenEngines(settings.engine).map(catalog));
  if (settings.mode === 'join') return joinLogs(entries, settings);
  if (settings.mode === 'replay') return replay(entries, settings, runEngine);
  if (settings.mode === 'inputs') {
    for (const entry of entries) {
      const input = await recipes(entry.engine);
      checkDefinitions(entry, input);
      const reviewed = Object.keys(input.commands).length;
      const skipped = Object.keys(input.skips ?? {}).length;
      const generated = entry.ids.length - reviewed - skipped;
      const unparsed = entry.ids.filter(id => !Object.hasOwn(input.commands, id) && !readable(entry.signatures[id])).length;
      console.log(entry.engine, reviewed, 'reviewed,', generated, 'generated (' + unparsed + ' unparsed),', skipped, 'skipped of', entry.ids.length);
    }
    return true;
  }
  let ok = true;
  for (const entry of entries) ok = await runEngine(entry, settings) && ok;
  return ok;
}

if (import.meta.main) {
  try { process.exitCode = await main(options()) ? 0 : 1; }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
