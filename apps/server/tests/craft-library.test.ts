import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ModulePublication, ModuleServices } from '@sanaa/contracts';
import { fixtureModule } from '@sanaa/fixture';
import { compose } from '../src/composition/index.js';

async function withLibrary(run: (services: ModuleServices, host: Awaited<ReturnType<typeof compose>>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-library-'));
  let services: ModuleServices | undefined;
  const fixture = { ...fixtureModule, contribute: (activation: Parameters<typeof fixtureModule.contribute>[0]) => {
    services = activation.services;
    return fixtureModule.contribute(activation);
  } };
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [fixture] });
  try {
    assert.ok((await host.dispatcher.call({ id: 'modules.install', input: { id: 'fixture' } }, 'owner')).ok);
    assert.ok(services);
    await run(services, host);
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
}

function item(directory: string, name: string): ModulePublication {
  return { id: randomUUID(), name, path: join(directory, name), provenance: { operation: 'fixture.file', sourceIds: [], params: {} } };
}

test('module publication files multiple outputs with notices, supports retries, and refuses an SVG raster read',
  () => withLibrary(async services => {
    const staging = await services.staging();
    try {
      const svg = item(staging.directory, 'output.svg');
      const pdf = item(staging.directory, 'output.pdf');
      await writeFile(svg.path, '<svg xmlns="http://www.w3.org/2000/svg"><metadata>private</metadata></svg>');
      await writeFile(pdf.path, '%PDF-1.7\n');
      const outputs = [svg, pdf];
      const result = await services.library.publishMany({ outputs });
      assert.deepEqual(result.resultAssetIds, [svg.id, pdf.id]);
      assert.deepEqual(result.notices, [
        'Sanaa could not remove metadata from this document file. It was saved with its metadata.',
      ]);
      assert.deepEqual(await services.library.publishMany({ outputs, stripMetadata: false }), { resultAssetIds: result.resultAssetIds, notices: [] });
      await assert.rejects(services.library.read(svg.id, 'image'), { code: 'invalid_input', message: 'Choose a Library image.' });
      const saved = await services.library.read(svg.id, 'vector');
      assert.equal(saved.mime, 'image/svg+xml');
      assert.equal(await readFile(saved.path, 'utf8'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
      const uncleaned = await services.library.read(pdf.id);
      assert.deepEqual(await readFile(uncleaned.path), await readFile(pdf.path));
    } finally { await staging.dispose(); }
  }));

test('a conflicting output leaves the rest of the batch unpublished', () => withLibrary(async (services, host) => {
  const staging = await services.staging();
  try {
    const prior = item(staging.directory, 'prior.pdf');
    const next = item(staging.directory, 'next.pdf');
    await Promise.all([prior, next].map(output => writeFile(output.path, '%PDF-1.7\n')));
    await services.library.publishMany({ outputs: [prior] });
    const conflict = { ...prior, provenance: { ...prior.provenance, operation: 'fixture.other' } };
    await assert.rejects(services.library.publishMany({ outputs: [next, conflict] }), { code: 'conflict' });
    await assert.rejects(host.library.get(next.id), { code: 'not_found' });
    assert.equal((await host.library.get(prior.id)).provenance?.operation, prior.provenance.operation);
  } finally { await staging.dispose(); }
}));

test('a batch can override the privacy setting and read back a native Craft project', () => withLibrary(async (services, host) => {
  const staging = await services.staging();
  const project = item(staging.directory, 'output.scraft');
  const bytes = '{"format_version":3,"name":"Song"}';
  const warning = 'Sanaa could not remove metadata from this project file. It was saved with its metadata.';
  const { library } = services;
  try {
    await writeFile(project.path, bytes);
    assert.deepEqual(await library.publishMany({ outputs: [project] }), { resultAssetIds: [project.id], notices: [warning] });
    const saved = await library.read(project.id, 'project');
    assert.equal(saved.mime, 'application/x-craft-project');
    assert.equal(await readFile(saved.path, 'utf8'), bytes);
    assert.deepEqual(await library.publishMany({ outputs: [project], stripMetadata: false }), { resultAssetIds: [project.id], notices: [] });

    const change = await host.dispatcher.call({ id: 'studio.settings.set', input: { stripMetadata: false } }, 'owner');
    assert.ok(change.ok);
    const second = { ...project, id: randomUUID() };
    assert.deepEqual(await library.publishMany({ outputs: [second] }), { resultAssetIds: [second.id], notices: [] });
    assert.deepEqual((await library.publishMany({ outputs: [{ ...project, id: randomUUID() }], stripMetadata: true })).notices, [warning]);
  } finally { await staging.dispose(); }
}));

test('module batches larger than 640 outputs are refused before filing', () => withLibrary(async ({ library }) => {
  const outputs = Array.from({ length: 641 }, () => item('/missing', 'output.pdf'));
  await assert.rejects(library.publishMany({ outputs }), { code: 'invalid_input', message: /640 results/ });
}));
