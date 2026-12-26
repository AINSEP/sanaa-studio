import { copyFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { mustRun } from '../attempt.mjs';

export const inputs = (ids, params = {}) => Object.fromEntries(ids.split(/\s+/).filter(Boolean).map(id => [id, { params }]));
export const file = (file, mime) => [{ file, mime }];
export const output = ({ paths }, name) => join(paths.output, name);
export const project = 'application/x-craft-project';
export const png = 'image/png';
export const pdf = 'application/pdf';
export const svg = 'image/svg+xml';
export const wav = 'audio/wav';
export const mp4 = 'video/mp4';
export const call = mustRun;
// Copy a file the engine wrote into the folder it may read from.
export async function readable({ session }, written) {
  const path = join(session.folders.input, basename(written));
  await copyFile(written, path);
  return path;
}
export const play = (...steps) => async context => {
  let result;
  for (const [command, params] of steps) result = await call(context, command, params);
  return result;
};
export const selectFields = (before, after, keys) => ({
  before: Object.fromEntries(keys.map(key => [key, before?.[key]])),
  after: Object.fromEntries(keys.map(key => [key, after?.[key]])),
});
export const contains = (results, expected) => {
  const before = JSON.stringify(results.before);
  const after = JSON.stringify(results.after);
  return { ok: Boolean(after?.includes(JSON.stringify(expected)) && !before?.includes(JSON.stringify(expected))),
    expected, beforeHasValue: before?.includes(JSON.stringify(expected)) ?? false, afterHasValue: after?.includes(JSON.stringify(expected)) ?? false };
};

// The recipe of one command on what its setup made. `params` may be a function of that setup's identifiers.
const resolve = (value, ids, context) => typeof value === 'function' ? value(ids, context) : value;
export const on = (setup, params = {}, check = {}) => ({
  setup, params: typeof params === 'function' ? context => params(context.setup, context) : params, ...check,
});

/** `pick` of what `read` replies must not be `expected` before the command and must be it afterwards. */
export const becomes = ({ read, params = {}, pick }, expected) => ({
  inspection: context => context.session.command(read, resolve(params, context.setup, context) ?? {}),
  compare: ({ before, after, setup }) => {
    const wanted = resolve(expected, setup);
    const [was, is] = [pick(before, setup), pick(after, setup)];
    const same = value => JSON.stringify(value) === JSON.stringify(wanted);
    return { ok: same(is) && !same(was), expected: wanted ?? null, before: was ?? null, after: is ?? null };
  },
});

const asks = (command, params = {}) => context => context.session.command(command, resolve(params, context.setup, context));
/** `name` is in what `command` replies only after the command under test. */
export const gains = (command, name, params) => ({
  inspection: asks(command, params), compare: results => contains(results, name),
});
/** `name` is in what `command` replies only before the command under test. */
export const loses = (command, name, params) => ({
  inspection: asks(command, params), compare: ({ before, after }) => contains({ before: after, after: before }, name),
});
/** A recipe whose command writes a text file that holds `includes`. */
export const writes = (name, includes, params = {}, setup = undefined) => ({
  setup, params: context => ({ path: output(context.session, name), ...params }),
  files: [{ file: name, mime: 'text/plain', includes }],
});
/** What `command` replies is not the same after the command under test. */
export const differs = (command, params) => ({
  inspection: asks(command, params),
  compare: ({ before, after }) => ({ ok: JSON.stringify(before) !== JSON.stringify(after), expected: 'a changed reply', before, after }),
});
