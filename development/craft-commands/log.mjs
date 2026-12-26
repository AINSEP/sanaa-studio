import { mkdir, open, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { digest } from './catalog.mjs';

export const replyLimitBytes = 8192;

export function evidence(raw) {
  if (raw === undefined) return { rawReply: null, replyBytes: 0, replySha256: null, replyTruncated: false };
  const bytes = Buffer.from(raw, 'utf8');
  const kept = bytes.subarray(0, replyLimitBytes);
  const prefix = new TextDecoder().decode(kept, { stream: true });
  return { rawReply: prefix, replyBytes: bytes.length, replySha256: digest(bytes), replyTruncated: kept.length < bytes.length };
}

export async function openLog(path, metadata) {
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, 'wx', 0o600);
  const write = row => file.appendFile(JSON.stringify(row) + '\n', 'utf8');
  try { await write({ kind: 'header', schema: 1, replyLimitBytes, ...metadata }); }
  catch (error) { await file.close(); throw error; }
  return { write, close: () => file.close() };
}

export async function readLog(path) {
  const text = await readFile(path, 'utf8');
  if (!text.endsWith('\n')) throw new Error('Incomplete JSON Lines log.');
  return text.trimEnd().split('\n').map(line => JSON.parse(line));
}

export function indexFinal(rows, ids) {
  const expected = new Set(ids);
  const seen = new Map();
  for (const row of rows.filter(row => row.kind === 'command' && row.via === 'direct')) {
    if (!expected.has(row.command) || seen.has(row.command)) throw new Error('Unexpected or duplicate final row: ' + row.command);
    validateOutcome(row);
    if (row.ran !== 'skipped' && !row.attempts?.some(attempt => attempt.phase === 'command' && Number.isInteger(attempt.requestId))) {
      throw new Error('No command attempt for ' + row.command);
    }
    validateEvidence(row);
    for (const attempt of row.attempts ?? []) validateEvidence(attempt);
    seen.set(row.command, row);
  }
  return { seen, missing: ids.filter(id => !seen.has(id)) };
}

// Only a generated input can be refused without failing. Neither it nor an unavailable command is confirmed or wrong.
// `changed` says only that the document is not what it was, so an unavailable command cannot have it.
function validateOutcome({ command, ran, checked, inputSource }) {
  const generated = inputSource === 'generated';
  const unjudged = ran === 'unavailable' || generated;
  if (!['reviewed', 'generated'].includes(inputSource)) throw new Error('No input source for ' + command);
  if (!['passed', 'failed', 'skipped', 'refused', 'unavailable'].includes(ran) || !['confirmed', 'changed', 'not-checked', 'wrong'].includes(checked) ||
    ran === 'refused' && !generated || unjudged && !(checked === 'not-checked' || generated && ran === 'passed' && checked === 'changed')) {
    throw new Error('Invalid outcome for ' + command);
  }
}

const passColumn = { confirmed: 'confirmed', changed: 'passedChanged', 'not-checked': 'passedUnchecked' };

export function totals(rows) {
  const groups = { rows: 0, generated: 0, confirmed: 0, passedUnchecked: 0, passedChanged: 0, wrong: 0, engine: 0, studio: 0, testInput: 0, unknown: 0,
    refused: 0, unavailable: 0, skipped: 0 };
  for (const { ran, checked, fault, inputSource } of rows) {
    groups.rows++;
    if (inputSource === 'generated') groups.generated++;
    if (ran === 'skipped') groups.skipped++;
    else if (ran === 'refused' || ran === 'unavailable') groups[ran]++;
    else if (ran === 'failed') groups[fault === 'test-input' ? 'testInput' : fault]++;
    else if (checked === 'wrong') groups.wrong++;
    else groups[passColumn[checked]]++;
  }
  return groups;
}

function validateEvidence(row) {
  if (row.rawReply === null) {
    if (row.replySha256 !== null || row.replyBytes !== 0) throw new Error('An absent reply has contradictory evidence.');
    return;
  }
  const rawLength = Buffer.byteLength(row.rawReply);
  if (rawLength > replyLimitBytes || !/^[0-9a-f]{64}$/u.test(row.replySha256)) {
    throw new Error('Invalid raw reply prefix or digest.');
  }
  if (row.replyTruncated ? row.replyBytes <= rawLength : row.replyBytes !== rawLength || digest(row.rawReply) !== row.replySha256) {
    throw new Error('The raw reply does not match its evidence.');
  }
}
