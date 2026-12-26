import assert from 'node:assert/strict';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { atStep, bestCommands, catalogOperations, closestIds, createCatalogs, withShape } from '@sanaa/craft/catalog';

const entry = (id: string, label: string) => ({ id, label, params: '{}' });
const file = {
  engine: 'test-cli', version: '1.0.0',
  commands: [entry('file.save', 'Save'), entry('file.saveCopy', 'Save a copy'), entry('layer.add', 'Add layer')],
};
const reason = 'It needs a window, and none is open here.';
const list = { engine: 'test-cli', version: '1.0.0', groups: [{ reason, ids: ['file.save'] }] };
const catalog = createCatalogs('test-cli', [file], [list]).listingFor('1.0.0');
const tools = catalogOperations(catalog, { prefix: 'test', label: 'Test' });

test('a command which cannot run is marked, and the others keep their row', () => {
  const rows = tools.list({ limit: 20 }).commands;
  assert.deepEqual(rows, [{ id: 'file.save', label: 'Save', unavailable: true }, { id: 'file.saveCopy', label: 'Save a copy' },
    { id: 'layer.add', label: 'Add layer' }]);
});

test('describing a command gives the reason only when it cannot run', () => {
  assert.equal(tools.describe({ command: 'file.save' }).unavailable, reason);
  assert.equal('unavailable' in tools.describe({ command: 'layer.add' }), false);
});

test('commands which run rank first', () => {
  const best = bestCommands(catalog.commands, { query: 'save' }, { matched: 2, describe: 'test.describe_command' }).best ?? [];
  assert.deepEqual(best.map(command => command.id), ['file.saveCopy', 'file.save']);
  assert.match(closestIds(catalog.commands, 'file.sav'), /file\.saveCopy, file\.save/u);
});

test('a failed step of such a command is answered with the reason', () => {
  const error = withShape(atStep(new Refusal('invalid_input', 'Refused.'), 'file.save'), catalog);
  assert.ok(error instanceof Refusal);
  assert.equal(error.message, 'Refused.\nfile.save cannot run here: ' + reason);
});

test('a list naming another engine or a command the catalog lacks is rejected', () => {
  assert.throws(() => createCatalogs('test-cli', [file], [{ ...list, engine: 'other-cli' }]), /engine must be test-cli/u);
  assert.throws(() => createCatalogs('test-cli', [file], [{ ...list, groups: [{ reason, ids: ['file.gone'] }] }]), /file\.gone/u);
});
