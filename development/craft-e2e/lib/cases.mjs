import { basename } from 'node:path';
import { readJson } from './files.mjs';

const idPattern = /^[a-z0-9][a-z0-9-]*$/;
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const strings = value => Array.isArray(value) && value.length > 0 && value.every(nonempty);
const optional = (value, valid) => value === undefined || valid(value);

const rules = [
  ['Case intent, engines, or judge criteria are missing.',
    spec => nonempty(spec.intent) && strings(spec.engines) && strings(spec.judgeCriteria)],
  ['A case requires 2–12 user turns.', spec => strings(spec.turns) && spec.turns.length >= 2 && spec.turns.length <= 12],
  ['"cannot" and "note" must be nonempty strings.', spec => optional(spec.cannot, nonempty) && optional(spec.note, nonempty)],
  ['"decline" must be true or false.', spec => optional(spec.decline, value => typeof value === 'boolean')],
  ['A case requires expected outputs, or a "cannot" reason.',
    spec => Array.isArray(spec.expectedOutputs) && (spec.expectedOutputs.length > 0 || nonempty(spec.cannot))],
];

export async function readCase(path) {
  const spec = await readJson(path);
  if (!idPattern.test(spec.id ?? '') || basename(path) !== spec.id + '.json') throw new Error('Case id must match the case filename.');
  const broken = rules.find(([, valid]) => !valid(spec));
  if (broken) throw new Error(spec.id + ': ' + broken[0]);
  return spec;
}
