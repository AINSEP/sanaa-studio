import assert from 'node:assert/strict';
import test from 'node:test';
import { captions } from '@sanaa/project-formats/captions';

const srt = '\uFEFF2\r\n01:00:03,042 --> 01:00:05,999\r\nEspañol &amp; 日本語\r\nSecond line\r\n\r\n' +
  '1\r\n00:00:01,010 --> 00:00:02,001\r\nSay &lt;hello&gt;\r\n';
test('plain SRT and VTT round trip millisecond timestamps, unicode and multiline entities', () => {
  const cues = captions.read('srt', srt);
  assert.deepEqual(cues, [
    { startMs: 1010, endMs: 2001, text: 'Say <hello>' },
    { startMs: 3603042, endMs: 3605999, text: 'Español & 日本語\nSecond line' },
  ]);
  for (const kind of ['vtt', 'srt'] as const) {
    const text = captions.write(kind, cues);
    const first = 'Say &lt;hello&gt;\n\n';
    const second = 'Español &amp; 日本語\nSecond line\n';
    assert.equal(text, kind === 'vtt'
      ? 'WEBVTT\n\n00:00:01.010 --> 00:00:02.001\n' + first + '01:00:03.042 --> 01:00:05.999\n' + second
      : '1\n00:00:01,010 --> 00:00:02,001\n' + first + '2\n01:00:03,042 --> 01:00:05,999\n' + second);
    assert.deepEqual(captions.read(kind, text), cues);
  }
});

test('caption text rejects a blank line but keeps single newlines', () => {
  assert.throws(() => captions.read('srt', '1\n00:00:00,000 --> 00:00:01,000\nfirst\n\nsecond\n'));
  assert.deepEqual(captions.read('srt', '1\n00:00:00,000 --> 00:00:01,000\nfirst\nsecond\n'),
    [{ startMs: 0, endMs: 1000, text: 'first\nsecond' }]);
});

test('VTT supports note blocks, cue IDs and short time but rejects settings and structured markup', () => {
  const valid = 'WEBVTT captions\n\nNOTE an editor note\n\na cue\n00:01.123 --> 00:02.003\nSpeaker\n';
  assert.deepEqual(captions.read('vtt', valid), [{ startMs: 1123, endMs: 2003, text: 'Speaker' }]);
  for (const text of [
    valid.replace('00:02.003', '00:02.003 align:start'), valid.replace('Speaker', '<v Person>Speaker'),
    valid.replace('00:02.003', '00:01.003'), valid.replace('a cue', 'STYLE'),
    valid.replace('00:02.003', '00:61.003'), 'WEBVTT\n\n' + 'λ'.repeat(25000),
  ]) assert.throws(() => captions.read('vtt', text));
});

test('lenient WebVTT keeps literal brackets and validates NUL after dropping notes', () => {
  const source = 'WEBVTT\n\nNOTE hidden\0note\n\n00:01.000 --> 00:02.000\n<<>';
  assert.deepEqual(captions.read('vtt', source), [{ startMs: 1000, endMs: 2000, text: '<<>' }]);
  assert.throws(() => captions.read('vtt', source.replace('<<>', 'cue\0text')), { code: 'invalid_input' });
});
