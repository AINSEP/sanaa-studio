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
