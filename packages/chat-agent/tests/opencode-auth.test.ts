import assert from 'node:assert/strict';
import test from 'node:test';
import { parseOpencodeAuth } from '../src/inventory.js';

// Redacted `opencode auth list` output: the box drawing and ANSI colour stay, key values do not.
const environmentOnly = [
  '\u001b[1m┌  Credentials ─────────────────────┐\u001b[0m',
  '│                                   │',
  '└───────────────────────────────────┘',
  '\u001b[1m┌  Environment ─────────────────────┐\u001b[0m',
  '│  SubQ                             │',
  '│  SUBQ_API_KEY                     │',
  '└───────────────────────────────────┘',
].join('\n');

const credentials = [
  '\u001b[1m┌  Credentials ─────────────────────┐\u001b[0m',
  '│  SubQ                             │',
  '│  oauth                            │',
  '└───────────────────────────────────┘',
  '\u001b[1m┌  Environment ─────────────────────┐\u001b[0m',
  '│                                   │',
  '└───────────────────────────────────┘',
].join('\n');

test('SubQ under Environment is an API key, not a sign-in', () => {
  assert.equal(parseOpencodeAuth(environmentOnly), 'signed-out');
});

test('SubQ under Credentials is signed in', () => {
  assert.equal(parseOpencodeAuth(credentials), 'signed-in');
});

test('no SubQ entry leaves the sign-in unverified', () => {
  assert.equal(parseOpencodeAuth('Credentials\n  Other\n'), 'unknown');
});
