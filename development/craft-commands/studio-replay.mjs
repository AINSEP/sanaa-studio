import { copyFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { redactor } from '../../apps/server/src/adapters/craft/files.ts';
import { engineOutput } from '../../packages/craft/src/output.ts';
import { parse, transcript } from './attempt.mjs';

const cutMarker = '…[cut]';

/** The Studio step's reply against the engine's own reply to the same steps on the same source file. */
export async function compareReplies(context, { job, command, recipe, steps }) {
  const texts = await replay(context, command, steps);
  const expected = texts.find(item => item.command === command)?.text;
  const actual = job.engineOutput?.find(item => item.command === command)?.text;
  return { equivalent: sameReply(actual, expected, recipe.project), cut: Boolean(actual?.endsWith(cutMarker)) };
}

// Studio keeps only the start of a long reply, so the direct reply is cut the same way and the kept text must match.
// A recipe's projection needs the whole reply, so a different cut reply cannot be judged for it.
function sameReply(actual, expected, project) {
  if (actual === undefined || expected === undefined) return undefined;
  if (actual.endsWith(cutMarker)) return actual === expected || (project ? undefined : false);
  const keep = project ?? (result => result);
  return isDeepStrictEqual(keep(parse(actual)), keep(parse(expected)));
}

/**
 * A fresh engine opens a copy of the same source file the way the Studio adapter does, then runs the same steps.
 * The replies pass the product's own redaction and limits.
 */
async function replay({ run, stage, spec, sourcePath, write }, command, steps) {
  const trace = transcript();
  const staging = sourcePath ? folders => copyFile(sourcePath, join(folders.input, spec.staged)) : undefined;
  try {
    return await run({ stage: staging ?? stage, observeRequest: trace.observeRequest, observeReply: trace.observeReply }, async session => {
      const path = sourcePath && join(session.folders.input, spec.staged);
      const bind = path ? await spec.open({ session, trace }, path) : undefined;
      const redact = await redactor([[dirname(session.folders.input), '<job>'], [session.engineDirectory, '<engine>'], [homedir(), '~']]);
      const texts = [];
      for (const step of steps) texts.push(redact(await runStep({ session, trace }, step, bind)));
      return engineOutput(steps, texts);
    });
  } finally { await write({ kind: 'studio-direct', via: 'studio', command, attempts: trace.attempts }); }
}

async function runStep({ session, trace }, step, bind) {
  const params = bind ? bind(step) : step.params;
  const result = await trace.invoke(session, session.command(step.command, params), 'studio-direct');
  if (result.reason !== undefined) throw new Error('The direct replay of ' + step.command + ' failed: ' + result.reason);
  return result.text;
}
