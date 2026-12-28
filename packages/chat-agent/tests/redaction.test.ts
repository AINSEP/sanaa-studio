import './fixtures/own-environment.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { incidentDetail } from '../src/redaction.js';

test('short environment values are redacted only as whole words, keeping the diagnostic readable', () => {
  const env = { ELECTRON_RUN_AS_NODE: '1', LANG: 'C', USER: 'la', SHORT_SECRET: 'pw9', NUMERIC_SECRET: '401' };
  const detail = incidentDetail(new Error('HTTP 401 from endpoint at line 12, Cannot read relative x; secret pw9 used'), env);
  assert.match(detail, /HTTP \[REDACTED:exact_secret\] from endpoint at line 12, Cannot read relative x/);
  assert.doesNotMatch(detail, /pw9/);
});

test('a long environment value is redacted even inside a word, and a glued sk- key is caught', () => {
  const env = { API_KEY: 'longsecretvalue42' };
  const detail = incidentDetail(new Error('prefixlongsecretvalue42suffix key_sk-abcdefghijklmnop1234'), env);
  assert.doesNotMatch(detail, /longsecretvalue42/);
  assert.doesNotMatch(detail, /sk-abcdefghijklmnop1234/);
});

test('six- and seven-character secrets are masked inside a diagnostic word', () => {
  const env = { SHORT_SECRET: 'zQ9kTm', OTHER_SECRET: 'uH4wPrL' };
  const detail = incidentDetail(new Error('prefixzQ9kTmsuffix prefixuH4wPrLsuffix'), env);
  assert.match(detail, /prefix\[REDACTED:exact_secret\]suffix prefix\[REDACTED:exact_secret\]suffix/);
});
