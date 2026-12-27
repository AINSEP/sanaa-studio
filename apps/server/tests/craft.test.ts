import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { maxDocumentBytes, maxImageBytes, Refusal } from '@sanaa/contracts';
import { atStep, catalogOperations, createCatalogs, sameStep, searchCatalog, withShape } from '@sanaa/craft/catalog';
import { stepIssues } from '@sanaa/craft/hygiene';
import { CraftFailure, jobFailure } from '@sanaa/craft/job';
import { engineOutput } from '@sanaa/craft/output';
import { catalogEntries, fakeCraftEngine } from '@sanaa/craft/testing';
import { createConfinement } from '../src/adapters/craft/confined.js';
import { runSteps } from '../src/adapters/craft/document.js';
import type { DiscoveryDescriptor } from '../src/adapters/craft/discovery.js';
import { createCraftEngine } from '../src/adapters/craft/engine.js';
import { LongReply, readCatalog, type HeadlessProtocol } from '../src/adapters/craft/headless.js';
import { macSandbox, unconfined } from '../src/adapters/craft/sandbox.js';
import { parseEngineVersion } from '../src/adapters/craft/version.js';
import { inspectMedia } from '../src/adapters/media/inspect.js';
import { mimeType } from '../src/adapters/media/signatures.js';
import { createErrors, operation } from '../src/errors.js';

test('shared hygiene rejects paths in name and preserves real text after checking for hidden characters', () => {
  const issues = stepIssues([{ command: 'text.add', params: { name: '/etc/passwd', text: '/etc/passwd' } }]);
  assert.deepEqual(issues.map(issue => issue.path), [[0, 'params', 'name']]);
  assert.deepEqual(stepIssues([{ command: 'text.add', params: { text: '/etc/passwd' } }]), []);
  assert.deepEqual(stepIssues([{ command: 'text.add', params: { text: 'hello\u200d' } }]).map(issue => issue.path), [[0, 'params', 'text']]);
});

test('shared output budgeting preserves characters and applies both byte budgets', () => {
  const steps = catalogEntries.map(entry => ({ command: entry.id, params: {} }));
  const output = engineOutput(steps, ['🙂'.repeat(12), '\u200b🙂'.repeat(12), 'text'], { stepBytes: 12, totalBytes: 21 });
  assert.deepEqual(output.map(value => value.text), ['🙂…[cut]', '…[cut]', '']);
  assert.ok(Buffer.byteLength(output.map(value => value.text).join('')) <= 21);
});

test('catalog pages search by all words and a missing version falls back to the newest catalog', () => {
  const catalogs = createCatalogs('test-craft', [
    { engine: 'test-craft', version: '1.1.0', commands: [] },
    { engine: 'test-craft', version: '1.10.0', commands: [...catalogEntries].reverse() },
  ]);
  const catalog = catalogs.listingFor('1.99.0');
  assert.equal(catalog.version, '1.10.0');
  const first = searchCatalog(catalog.commands, { query: 'edit IMAGE', limit: 1 });
  assert.equal(first.next, 'edit.crop');
  const second = searchCatalog(catalog.commands, { query: 'edit image', cursor: first.next ?? undefined, limit: 1 });
  assert.deepEqual(second, { rows: [catalogEntries[1]], next: null });
});

const listing = () => {
  const catalogs = createCatalogs('test-craft', [{ engine: 'test-craft', version: '1.0.0', commands: [...catalogEntries] }]);
  return catalogOperations(catalogs.listingFor('1.0.0'), { prefix: 'test', label: 'TestCraft' });
};

test('a searched first page adds ranked matches with params; the word match and its paging stay as they are', () => {
  const actions = listing();
  const rows = catalogEntries.map(({ id, label }) => ({ id, label }));
  assert.deepEqual(actions.list({ limit: 20 }), { catalog: '1.0.0', commands: rows, next: null }, 'No query, no ranked matches.');

  const first = actions.list({ query: 'image', limit: 1 });
  assert.deepEqual([first.commands, first.next, first.note], [[rows[0]], 'edit.crop', undefined]);
  assert.deepEqual(first.best?.toSorted((a, b) => a.id.localeCompare(b.id)), catalogEntries, 'The page limit does not cut best.');

  const second = actions.list({ query: 'image', cursor: 'edit.crop', limit: 1 });
  assert.deepEqual(second, { catalog: '1.0.0', commands: [rows[1]], next: 'edit.flip' }, 'A later page has no ranked matches.');
});

test('a query no command matches word for word still answers with the closest commands and says so', () => {
  const actions = listing();
  const found = actions.list({ query: 'flip sideways', limit: 20 });
  assert.deepEqual([found.commands, found.best?.[0]], [[], catalogEntries[1]]);
  assert.match(found.note ?? '', /best/);
  const note = 'No command matches these words. Try other words, or list without a query.';
  for (const query of ['zzz', '??']) assert.deepEqual(actions.list({ query, limit: 20 }), { catalog: '1.0.0', note, commands: [], next: null });
  assert.deepEqual(actions.list({ query: 'zzz', cursor: 'edit.crop', limit: 20 }), { catalog: '1.0.0', commands: [], next: null });
});

test('best cuts long parameter docs and names the tool that has them; describe keeps the whole text', () => {
  const long = { id: 'script.run', label: 'Run script', params: 'x'.repeat(4000) };
  const short = { id: 'script.stop', label: 'Stop script', params: 'y'.repeat(1500) };
  const catalogs = createCatalogs('test-craft', [{ engine: 'test-craft', version: '1.0.0', commands: [long, short] }]);
  const actions = catalogOperations(catalogs.listingFor('1.0.0'), { prefix: 'test', label: 'TestCraft' });
  const best = actions.list({ query: 'script', limit: 20 }).best ?? [];
  assert.deepEqual(best.toSorted((a, b) => a.id.localeCompare(b.id)),
    [{ ...long, params: 'x'.repeat(1500) + '… (cut; test.describe_command has all of it)' }, short]);
  assert.equal(actions.describe({ command: 'script.run' }).params, long.params);
});

test('an unknown command id is refused with the closest ids', () => {
  const actions = listing();
  assert.throws(() => actions.describe({ command: 'edit.flip_image' }),
    { code: 'not_found', message: /not in the pinned TestCraft catalog\. Closest ids: edit\.flip, / });
  assert.throws(() => actions.describe({ command: 'zzz' }), { code: 'not_found', message: /catalog\.$/ });
});

test('a refused step keeps the engine reason whole and says what the command takes within the failure limit', () => {
  const catalog = createCatalogs('test-craft', [{ engine: 'test-craft', version: '1.0.0', commands: [...catalogEntries] }]).listingFor('1.0.0');
  const shaped = (reason: string, command: string) => {
    const error = withShape(atStep(new Refusal('invalid_input', reason), command), catalog);
    assert.ok(error instanceof Refusal && error.code === 'invalid_input');
    return error.message;
  };
  assert.equal(shaped('Bad width.', 'edit.crop'), 'Bad width.\nedit.crop takes: width, height');
  assert.equal(shaped('x'.repeat(581), 'edit.crop'), 'x'.repeat(581) + '\nedit.crop takes: …', 'Only the added text is cut.');
  for (const length of [599, 601]) assert.equal(shaped('x'.repeat(length), 'edit.crop'), 'x'.repeat(length));
  assert.match(shaped('Unknown command.', 'edit.flip_image'), /^Unknown command\.\nClosest ids: edit\.flip, /);
  assert.equal(shaped('Refused.', 'read.size'), 'Refused.', 'A command without parameters adds nothing.');
});

test('only a marked step refusal gains the command shape, and a rebuilt error keeps the mark', async () => {
  const catalog = createCatalogs('test-craft', [{ engine: 'test-craft', version: '1.0.0', commands: [...catalogEntries] }]).listingFor('1.0.0');
  const unmarked = new Refusal('invalid_input', 'Bad input.');
  const unavailable = atStep(new CraftFailure('unavailable', 'Timed out.', 503), 'edit.crop');
  for (const error of [unmarked, unavailable]) assert.equal(withShape(error, catalog), error);
  const failed = new CraftFailure('invalid_input', 'Bad axis.', 422);
  const steps = [{ command: 'edit.flip', params: {} }];
  const thrown = await runSteps({ steps, signal: new AbortController().signal, progress: () => {} },
    { command: async () => { throw failed; }, redact: text => text }).catch((error: unknown) => error);
  const rebuilt = withShape(sameStep(thrown, new CraftFailure('invalid_input', 'Bad axis.', 422)), catalog);
  assert.ok(rebuilt instanceof CraftFailure && rebuilt.status === 422);
  assert.equal(rebuilt.message, 'Bad axis.\nedit.flip takes: axis');
});

test('catalogs accept extra engine and command metadata', () => {
  const [entry] = catalogEntries;
  const catalogs = createCatalogs('test-craft', [
    { engine: 'test-craft', version: '1.0.0', metadata: {}, commands: [{ ...entry, purpose: 'Editing' }] },
  ]);
  assert.deepEqual(catalogs.catalogFor('1.0.0')?.commands, [entry]);
});

test('version output must use name and semver on the first line', () => {
  assert.deepEqual(parseEngineVersion(' pdfcraft 0.23.2-rc.1\r\nother lines'), { name: 'pdfcraft', version: '0.23.2-rc.1' });
  for (const value of ['0.23.2', 'pdfcraft version 0.23.2', '\npdfcraft 0.23.2', 'pdfcraft 0.23.2 extra']) {
    assert.throws(() => parseEngineVersion(value), { message: /"name version"/, code: 'unavailable' });
  }
});

test('sandbox failure names the engine and preserves its unavailable code', async () => {
  const sandbox = macSandbox({ hidden: [], label: 'TestCraft', launcher: join(tmpdir(), 'sanaa-missing-craft-sandbox') });
  await assert.rejects(sandbox.wrap({ command: process.execPath, args: ['--version'] }, { readable: [], writable: [] }),
    { message: /TestCraft runs only inside the macOS sandbox/, code: 'unavailable' });
});

test('typed engine errors keep their code and message in jobs and tool dispatch, with incident IDs for 5xx', async () => {
  for (const status of [503, 422]) {
    const code = status === 503 ? 'unavailable' : 'invalid_input';
    const failure = new CraftFailure(code, 'Specific test engine failure.', status);
    const { engine } = fakeCraftEngine(async () => { throw failure; });
    const work = () => engine.runAny({ source: { path: '/in/source', mime: 'image/png' }, output: '/out/result', steps: [],
      format: 'png', signal: new AbortController().signal, progress: () => undefined });
    const result = await operation(createErrors(), { name: 'craft.test', work: async () => ({ ok: true, value: await work() }) });
    assert.ok(!result.ok && result.code === code && result.message === failure.message);
    assert.equal(Boolean(result.errorId), status === 503);
    const job = jobFailure(failure, () => 'ERR-TEST', 'Generic error');
    assert.deepEqual(job, { state: 'failed', code, message: failure.message, errorId: status === 503 ? 'ERR-TEST' : null });
  }
});

const protocol: HeadlessProtocol = {
  label: 'TestCraft', serverName: 'test-server', args: folders => ['custom-catalog-mode', folders.input, folders.output],
  messages: { timeout: 'Test catalog timed out.', refused: 'Test catalog stopped.', overflow: 'Test catalog printed too much.' },
  catalog: { name: 'actions', arguments: { full: true } },
};

test('a headless descriptor supplies launch arguments, identity and the catalog operation', { skip: process.platform === 'win32' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-protocol-'));
  const folders = { input: join(root, 'in'), output: join(root, 'out'), home: join(root, 'home') };
  const command = join(root, 'test-craft');
  const fixture = fileURLToPath(new URL('./fixtures/craft-catalog.mjs', import.meta.url));
  try {
    await Promise.all(Object.values(folders).map(path => mkdir(path)));
    await writeFile(command, '#!/bin/sh\nexec "' + process.execPath + '" "' + fixture + '" "$@"\n');
    await chmod(command, 0o755);
    const confinement = createConfinement({ root, label: protocol.label, overrides: { sandbox: unconfined() } });
    const setup = { command, folders, protocol, confinement, signal: AbortSignal.timeout(5000) };
    assert.deepEqual(await readCatalog(setup), { version: '1.2.3', commands: catalogEntries });
    await assert.rejects(readCatalog({ ...setup, protocol: { ...protocol, serverName: 'other' } }), /TestCraft headless mode did not identify itself/);
    const errorProtocol = { ...protocol, catalog: { ...protocol.catalog, arguments: { typedStatus: 503 } } };
    await assert.rejects(readCatalog({ ...setup, protocol: errorProtocol }),
      { code: 'unavailable', message: 'Engine-specific failure.', status: 503 });
    const longProtocol = { ...protocol, catalog: { ...protocol.catalog, arguments: { longReply: true } } };
    const long = await readCatalog({ ...setup, protocol: longProtocol }).catch((error: unknown) => error);
    assert.ok(long instanceof LongReply);
    const steps = [{ command: 'file.printBooklet', params: {} }];
    await assert.rejects(runSteps({ steps, signal: setup.signal, progress: () => {} },
      { command: async () => { throw long; }, redact: text => text }),
    { code: 'invalid_input', message: /^Step 1 \(file\.printBooklet\): .*longer than 2097152 characters.*saved nothing.*export tool/ });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('Library signature detection and filing use the limit for each kind', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-limits-'));
  const path = join(root, 'output');
  try {
    assert.equal(mimeType(Buffer.from('RIFF\0\0\0\0WAVE')), 'audio/wav');
    assert.equal(mimeType(Buffer.from('<?xml version="1.0"?><svg/>')), 'image/svg+xml');
    assert.equal(mimeType(Buffer.from('{"OTIO_SCHEMA":"Timeline.1"}')), 'application/vnd.otio+json');
    await writeFile(path, '%PDF-1.7\n');
    await truncate(path, maxImageBytes + 1);
    const { mime, bytes } = await inspectMedia(path);
    assert.deepEqual({ mime, bytes }, { mime: 'application/pdf', bytes: maxImageBytes + 1 });
    await truncate(path, maxDocumentBytes + 1);
    await assert.rejects(inspectMedia(path), { code: 'invalid_input', message: /2048 MiB/ });
    await writeFile(path, Buffer.from('89504e470d0a1a0a', 'hex'));
    await truncate(path, maxImageBytes + 1);
    await assert.rejects(inspectMedia(path), { code: 'invalid_input', message: /256 MiB/ });
    assert.throws(() => mimeType(Buffer.from('<html><svg/></html>')), Refusal);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('discovery refuses unsupported platforms even when the owner configured a path', async () => {
  const release = { id: 'test-craft', version: '1.2.3', artifacts: {} };
  const descriptor: DiscoveryDescriptor = {
    release, executable: release.id, label: 'TestCraft', acceptsVersion: version => version,
    messages: { override: 'override', missing: 'missing', overrideMissing: 'override missing', notFile: 'not a file',
      notExecutable: 'not executable', launch: 'launch failed', noVersion: 'no version', unsupported: () => 'unsupported',
      versionRun: protocol.messages },
  };
  const options = { root: tmpdir(), override: process.execPath, platform: 'linux' } as const;
  const engine = createCraftEngine(options, descriptor, launch => ({ launch }));
  assert.deepEqual(engine.presence(), { ok: false, message: 'This engine is not available for this computer yet.' });
  await assert.rejects(engine.launch(), { code: 'unavailable', message: /not available for this computer/ });
});
