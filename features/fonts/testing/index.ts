import assert from 'node:assert/strict';
import { exampleId, Refusal, type FontRecord } from '@sanaa/contracts';
import type { CatalogPackage, FontCatalog, FontStorage, FontRepo, FontEngine } from '../src/ports.js';

export function fixtureCatalog(packages: CatalogPackage[], options: { isOffline?(): boolean } = {}): FontCatalog {
  return {
    async browse() {
      return options.isOffline?.() ? { status: 'offline', items: [] }
        : { status: 'online', items: packages.map(item => structuredClone(item.family)).sort((a, b) => a.name.localeCompare(b.name)) };
    },
    async download(key) {
      if (options.isOffline?.()) throw new Refusal('unavailable', 'The font catalog is offline.');
      const item = packages.find(pkg => pkg.family.key === key);
      if (!item) throw new Refusal('not_found', 'No catalog font matches that key.');
      return structuredClone(item);
    },
  };
}

export async function runFontCatalogContract(catalog: FontCatalog, expected: CatalogPackage) {
  const result = await catalog.browse();
  assert.equal(result.status, 'online', 'An available catalog is marked online.');
  assert.deepEqual(result.items.find(item => item.key === expected.family.key), expected.family, 'Browse returns the family and license.');
  const installed = await catalog.download(expected.family.key);
  assert.deepEqual(installed.family, expected.family, 'Download returns the same family metadata.');
  assert.deepEqual([...installed.notice.bytes], [...expected.notice.bytes], 'The license accompanies the family.');
  assert.equal(installed.notice.name, expected.notice.name, 'Adapters preserve the source license filename.');
  assert.deepEqual(installed.files.map(file => ({ name: file.name, bytes: [...file.bytes] })),
    expected.files.map(file => ({ name: file.name, bytes: [...file.bytes] })), 'Download keeps the distinct font faces.');
  await assert.rejects(catalog.download('does-not-exist'), { code: 'not_found' }, 'Unknown family keys produce a typed refusal.');
}

export function memoryFontStorage(): FontStorage {
  const groups = new Map<string, Map<string, Uint8Array>>();
  return {
    async save({ id, files }) {
      if (groups.has(id)) throw new Error('Font bundle already exists.');
      groups.set(id, new Map(files.map(file => [file.name, structuredClone(file.bytes)])));
    },
    async read({ id, name }) { return structuredClone(groups.get(id)?.get(name)); },
    async remove(id) { groups.delete(id); },
  };
}

export async function runFontStorageContract(storage: FontStorage) {
  const file = { id: exampleId, name: 'Example.ttf' };
  const license = { id: file.id, name: 'OFL.txt' };
  assert.equal(await storage.read(file), undefined, 'Unknown font bytes are not readable.');
  const bytes = new Uint8Array([1, 2, 3]);
  await storage.save({ id: file.id, files: [{ name: file.name, bytes }, { name: license.name, bytes }] });
  assert.deepEqual([...(await storage.read(file))!], [...bytes], 'Font bytes are preserved.');
  assert.deepEqual([...(await storage.read(license))!], [...bytes], 'The license is accessible beside the font.');
  await assert.rejects(storage.save({ id: file.id, files: [{ name: file.name, bytes }] }), 'Publishing cannot overwrite an existing bundle.');
  await storage.remove(file.id);
  assert.equal(await storage.read(license), undefined, 'Removing the font also removes its license.');
}

export function memoryFontRepo(): FontRepo {
  const rows = new Map<string, FontRecord>();
  const keyFor = (font: FontRecord) => font.source.kind === 'catalog' ? font.source.key : undefined;
  const byCatalog = async (key: string) => structuredClone([...rows.values()].find(font => keyFor(font) === key));
  return {
    byCatalog,
    async get(id) { return structuredClone(rows.get(id)); },
    async list({ after = '', limit }) { return [...rows.keys()].sort().filter(id => id > after).slice(0, limit).map(id => structuredClone(rows.get(id)!)); },
    async insert(value) {
      const key = keyFor(value);
      if (rows.has(value.id) || (key && await byCatalog(key))) return false;
      rows.set(value.id, structuredClone(value));
      return true;
    },
    async remove(id) { rows.delete(id); },
  };
}

export async function runFontRepoContract(repo: FontRepo) {
  const font: FontRecord = { id: exampleId, name: 'Abel', primary: 'Abel-Regular.ttf', faces: ['Abel-Regular.ttf'],
    source: { kind: 'catalog', key: 'abel', license: 'OFL-1.1', licenseFile: 'OFL.txt' } };
  assert.equal(await repo.insert(font), true, 'An installed font can be recorded.');
  assert.equal(await repo.insert({ ...font, id: crypto.randomUUID() }), false, 'One family cannot be recorded twice.');
  assert.deepEqual(await repo.byCatalog('abel'), font, 'Catalog records retain the license and face.');
  assert.deepEqual(await repo.list({ after: font.id, limit: 10 }), [], 'The list honors its cursor.');
  await repo.remove(font.id);
  assert.equal(await repo.get(font.id), undefined, 'Removal hides the record.');
}

export function runFontEngineContract(engine: FontEngine, font: { name: string; bytes: Uint8Array }) {
  assert.deepEqual(engine.inspect(font.bytes), { name: font.name, format: 'ttf' }, 'Font names come from the font itself.');
  const outline = engine.outline({ bytes: font.bytes, text: 'VV' });
  assert.match(outline, /^M/, 'The engine produces a vector outline.');
  assert.notEqual(outline, engine.outline({ bytes: font.bytes, text: 'V' }), 'Repeated glyphs advance rather than overpaint.');
  assert.equal(outline, engine.outline({ bytes: font.bytes, text: 'VV' }), 'Repeated shaping is deterministic.');
  const first = engine.outline({ bytes: font.bytes, text: 'V' }), both = engine.outline({ bytes: font.bytes, text: 'V\nV' });
  const numbers = (path: string) => (path.match(/-?\d[\d.e-]*/g) ?? []).map(Number);
  const second = numbers(both.slice(first.length));
  assert.ok(both.startsWith(first), 'The first line stays where it was.');
  assert.equal(second.length, numbers(first).length, 'The second line draws the same glyph.');
  assert.ok(numbers(first).every((value, index) => Math.abs(second[index]! - value - (index % 2 ? 1.2 : 0)) < 0.0001),
    'A new line starts at the left edge, 1.2 times the font size lower.');
  assert.equal(engine.outline({ bytes: font.bytes, text: 'V\r\nV' }), both, 'A Windows line break counts once.');
  assert.equal(engine.outline({ bytes: font.bytes, text: ' ' }), '', 'Whitespace does not draw a visible glyph.');
  const fitted = (text: string, width: number) => engine.outline({ bytes: font.bytes, text, width });
  assert.equal(fitted('V V', 100), engine.outline({ bytes: font.bytes, text: 'V V' }), 'Text that fits its box stays on one line.');
  assert.equal(fitted('V V', 0.001), both, 'Text wider than its box breaks between words.');
  assert.equal(fitted('VV', 0.001), both, 'A word wider than its box breaks between letters and loses none.');
  assert.throws(() => engine.inspect(new Uint8Array(32)), { code: 'invalid_input' }, 'Invalid font bytes produce a typed refusal.');
}
