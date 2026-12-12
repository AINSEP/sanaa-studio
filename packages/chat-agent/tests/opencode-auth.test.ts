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

// Studio strips SUBQ_API_KEY, so OpenCode lists no Environment section and a signed-out owner has SubQ nowhere.
const nowhere = [
  '\u001b[1m┌  Credentials ─────────────────────┐\u001b[0m',
  '│  Anthropic                        │',
  '│  oauth                            │',
  '└───────────────────────────────────┘',
].join('\n');

test('a readable list without SubQ anywhere is signed out', () => {
  assert.equal(parseOpencodeAuth(nowhere), 'signed-out');
  assert.equal(parseOpencodeAuth('Credentials\n  Other\n'), 'signed-out');
});

test('output without a Credentials section leaves the sign-in unverified', () => {
  assert.equal(parseOpencodeAuth(''), 'unknown');
  assert.equal(parseOpencodeAuth('Error: unknown command "auth"\n'), 'unknown');
});

test('a section ends at its box close, a new box or a plain heading', () => {
  // OpenCode's own layout: each section opens with ┌ and closes with └ and a count.
  const afterClose = ['┌  Credentials', '│', '●  Anthropic oauth', '│', '└  1 credentials', 'SubQ is available as a provider'].join('\n');
  const laterBox = ['┌  Credentials', '●  Anthropic oauth', '┌  Providers', '●  SubQ'].join('\n');
  const laterHeading = ['Credentials', '  Anthropic', 'Providers', '  SubQ'].join('\n');
  for (const output of [afterClose, laterBox, laterHeading]) assert.equal(parseOpencodeAuth(output), 'signed-out');
  assert.equal(parseOpencodeAuth(['┌  Credentials', '│', '●  SubQ oauth', '│', '└  1 credentials'].join('\n')), 'signed-in');
});
