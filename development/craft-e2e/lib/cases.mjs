import { basename } from 'node:path';
import { readJson } from './files.mjs';

const idPattern = /^[a-z0-9][a-z0-9-]*$/;
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const strings = value => Array.isArray(value) && value.length > 0 && value.every(nonempty);

function validateTurns(turns) {
  if (!strings(turns) || turns.length < 2 || turns.length > 4) throw new Error('A case requires 2–4 user turns.');
}

export async function readCase(path) {
  const spec = await readJson(path);
  if (!idPattern.test(spec.id ?? '') || basename(path) !== spec.id + '.json') throw new Error('Case id must match the case filename.');
  if (!nonempty(spec.intent) || !strings(spec.engines) || !strings(spec.judgeCriteria)) throw new Error('Case intent, engines, or judge criteria are missing.');
  validateTurns(spec.turns);
  if (!Array.isArray(spec.expectedOutputs) || !spec.expectedOutputs.length) throw new Error('A case requires expected outputs.');
  return spec;
}
