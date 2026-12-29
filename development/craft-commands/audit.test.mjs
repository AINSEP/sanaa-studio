import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { checkPdf } from '../../apps/server/tests/fixtures/craft-live-media.ts';
import { failure } from './attempt.mjs';
import { catalog, digest, disagreements, readOnlyIds, sample, textList } from './catalog.mjs';
import { runCommand, runControls } from './direct.mjs';
import { evidence, indexFinal, replyLimitBytes } from './log.mjs';
import { refusalLines } from './summary.mjs';

const wire = command => ({ name: 'command_run', arguments: { id: command, params: {} } });

function sessionWith(invoke) {
  return async ({ observeRequest, observeReply }, body) => {
    let id = 0;
    return body({
      command: wire,
      invoke: request => invoke(request, {
        sent: () => observeRequest(++id),
        reply: text => observeReply(text),
      }),
    });
  };
}

test('hashes the complete reply and clips at a UTF-8 boundary', () => {
  const raw = 'a'.repeat(replyLimitBytes - 1) + '🟢 extra';
  const entry = evidence(raw);
  assert.equal(entry.replyBytes, Buffer.byteLength(raw));
  assert.equal(entry.replySha256, digest(raw));
  assert.equal(entry.replyTruncated, true);
  assert.equal(entry.rawReply, 'a'.repeat(replyLimitBytes - 1));
});

test('requires a send before counting a command row and rejects a second final row', async () => {
  const run = sessionWith(async () => { throw new Error('session ended before send'); });
  const row = await runCommand({ run, engine: 'materialcraft' }, 'graph.size', {});
  assert.deepEqual(indexFinal([row], ['graph.size']).missing, ['graph.size']);

  const live = sessionWith(async (_, observer) => {
    observer.sent();
    observer.reply('{"id":1,"result":{"content":[]}}');
    return '{"width":64,"height":64}';
  });
  const final = await runCommand({ run: live, engine: 'materialcraft' }, 'graph.size', {});
  assert.equal(final.ran, 'passed');
  assert.equal(final.checked, 'not-checked');
  assert.equal(indexFinal([final], ['graph.size']).seen.size, 1);
  assert.throws(() => indexFinal([final, final], ['graph.size']), /duplicate final row/);
  assert.throws(() => indexFinal([{ ...final, rawReply: 'changed' }], ['graph.size']), /does not match/);
});

test('a refusal can be retried without discarding its first request and reply', async () => {
  let started = 0;
  const run = sessionWith(async (_, observer) => {
    observer.sent();
    const text = ++started === 1 ? '{"ok":false,"error":"Missing selection"}' : '{"ok":true}';
    observer.reply(text);
    return text;
  });
  const result = await runCommand({ run, engine: 'materialcraft' }, 'edit.copy', { retry: { params: { ids: [1] } } });
  assert.equal(result.ran, 'passed');
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].reason, 'Missing selection');
  assert.equal(result.attempts[1].reason, null);
});

test('a control must refuse after dispatch', async () => {
  const rows = [];
  const run = sessionWith(async ({ arguments: args }, observer) => {
    observer.sent();
    return args.id === 'unknown-type' ? '{"error":"Invalid argument"}' : '{}';
  });
  const good = () => wire('valid');
  const bad = () => wire('unknown-type');
  const controls = { wrongType: { good, bad }, outside: { good, bad } };
  const ok = await runControls({ run, log: row => rows.push(row) }, controls);
  assert.equal(ok, false);
  assert.equal(rows[0].ran, 'passed');
  assert.equal(rows[1].checked, 'confirmed');
  assert.equal(rows[2].checked, 'confirmed');
});

test('finds a page in a compressed object stream and still fails a PDF without a page', () => {
  const pdf = objects => Buffer.concat([
    Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'),
    deflateSync(objects), Buffer.from('\nendstream\nendobj\nstartxref\n9\n%%EOF\n'),
  ]);
  checkPdf(pdf('2 0 << /Type /Page >>'));
  assert.throws(() => checkPdf(pdf('2 0 << /Type /Pages /Count 0 >>')), /no page object/u);
});

test('reads a text command list only when it holds every counted command', () => {
  const list = count => count + ' commands (id — label [menu] (shortcut) params; * = undoable):\nnode.create* — Create layer {x?}\nframe.presets — List frame presets {}';
  assert.deepEqual(textList(list(2)), ['node.create', 'frame.presets']);
  assert.equal(textList(list(3)), undefined);
  assert.equal(textList('{"commands":[]}'), undefined);
});

test('seeded sampling is independent of input ordering', () => {
  const ids = Array.from({ length: 79 }, (_, i) => 'audit.command.' + i);
  assert.deepEqual(sample(ids, 5, 'sample'), sample(ids.toReversed(), 5, 'sample'));
  assert.equal(sample(ids, 5, 'sample').length, 4);
});

test('the list of commands which cannot run has to agree with the engine in both directions', async () => {
  const rows = [{ command: 'a', ran: 'unavailable' }, { command: 'b', ran: 'refused' }, { command: 'c', ran: 'unavailable' },
    { command: 'd', ran: 'passed' }, { command: 'e', ran: 'skipped' }];
  assert.deepEqual(disagreements(rows, ['a', 'b', 'e']),
    [{ command: 'b', listed: true, ran: 'refused' }, { command: 'c', listed: false, ran: 'unavailable' }]);
  assert.ok((await catalog('vectorcraft')).unavailable.includes('file.export.pdf'));
  assert.ok((await catalog('photocraft')).unavailable.includes('layer.exportAs'));
  assert.deepEqual((await catalog('soundcraft')).unavailable, []);
});

test('a failed check keeps the issues it lists as its reason', () => {
  const reply = { ok: false, issues: [{ code: 'noCut', message: 'No cut lines are in the selection.' }, { code: 'bare' }] };
  assert.equal(failure(JSON.stringify(reply)), 'No cut lines are in the selection. {"code":"bare"}');
  assert.equal(failure(JSON.stringify({ ok: false, issues: [] })), 'Engine reported failure.');
});

test('takes read-only commands from what the live catalog says, not from their names', () => {
  const list = [{ id: 'a.list', read_only: true }, { id: 'b.get', mutates: false }, { id: 'c.list', mutates: true }, { id: 'd.info' }, 'e.text'];
  assert.deepEqual(readOnlyIds(list), ['a.list', 'b.get']);
});


test('a change only the saved document shows counts, and a document which saves differently each time does not', async () => {
  const run = sessionWith(async (request, observer) => {
    observer.sent();
    observer.reply('{}');
    return JSON.stringify({ result: null });
  });
  const judged = async saves => {
    let at = 0;
    const recipe = { inspection: () => wire('document.inspect'), snapshot: () => saves[at++] };
    return runCommand({ run, engine: 'designcraft' }, 'object.opacity', recipe);
  };
  const changed = await judged(['old', 'old', 'new', 'new']);
  assert.deepEqual([changed.checked, changed.compared.savedChanged], ['changed', true]);
  const same = await judged(['old', 'old', 'old', 'old']);
  assert.deepEqual([same.checked, same.compared.savedChanged], ['not-checked', false]);
  const unstable = await judged(['first', 'second', 'third', 'fourth']);
  assert.deepEqual([unstable.checked, unstable.compared.savedChanged], ['not-checked', undefined]);
});

test('lists still-refused commands under their final reason group', () => {
  const rows = [
    { command: 'edit.copy', ran: 'refused', reason: 'Nothing is selected' },
    { command: 'edit.cut', ran: 'unavailable', reason: 'No selection' },
    { command: 'file.place', ran: 'refused', firstReason: 'No selection', reason: 'Missing input file' },
    { command: 'edit.paste', ran: 'refused', reason: 'No selection' },
    { command: 'edit.clear', ran: 'passed', firstReason: 'No selection' },
  ];
  assert.deepEqual(refusalLines('vectorcraft', rows), [
    '- vectorcraft: 3',
    '  - File or media (1): `file.place`',
    '  - Selection (2): `edit.copy`, `edit.paste`',
  ]);
});
