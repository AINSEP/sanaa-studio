import { existsSync } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

/** Every module's manifest, so a new module's pages are swept without editing the sweep. */
export async function moduleManifests() {
  const features = new URL('../../../../features/', import.meta.url);
  const found = [];
  for (const name of await readdir(features)) {
    const file = new URL(name + '/manifest.ts', features);
    if (name === 'fixture' || !existsSync(file)) continue;
    found.push(...Object.values(await import(file)).filter(value => value?.routes));
  }
  return found;
}

/** Show the modules' pages as installed ones, without downloading any engine. */
export async function withModules(context, manifests) {
  await context.route('**/api/registry', async route => {
    const response = await route.fetch();
    const registry = await response.json();
    const routes = [...registry.routes, ...manifests.flatMap(manifest => manifest.routes)];
    await route.fulfill({ response, json: { ...registry, routes, installed: manifests.map(manifest => manifest.id) } });
  });
}

const blank = surface => '<!doctype html><meta name="color-scheme" content="light dark">'
  + '<body style="margin:0;height:100vh;background:' + surface + '"></body>';

/** A real editor cannot run here: a blank page in the editor's own colours stands in, so Studio draws its parts around it. */
export async function standInEditors(context, manifests) {
  const editors = manifests.flatMap(manifest => manifest.routes).flatMap(route => route.editor ? [route.editor] : []);
  await context.route('**/editors/**', route => {
    const path = new URL(route.request().url()).pathname;
    const editor = editors.find(each => path.startsWith('/editors/' + each.moduleId + '/'));
    if (!editor) return route.fulfill({ status: 404 });
    // An editor that names no dark colours wears Studio's own dark ones.
    const dark = editor.colors?.surface ?? '#101011';
    const surface = editor.light ? 'light-dark(' + editor.light.surface + ',' + dark + ')' : dark;
    return route.fulfill({ contentType: 'text/html', body: blank(surface) });
  });
}

/** One approval waiting, and a Library list that fails, so the request card and an error toast show. */
export async function approvalAndFailure(page) {
  const approval = { id: '20000000-0000-4000-8000-000000000001', tool: 'folder.delete', label: 'Delete a folder',
    input: { id: 'sample-folder' }, expiresAt: Date.UTC(2026, 0, 12, 12, 10) };
  await page.route('**/api/tools/call', route => {
    const { id } = route.request().postDataJSON();
    if (id === 'studio.approvals.list') return route.fulfill({ json: { ok: true, value: [approval] } });
    // Answering the request fails, which is what raises the error toast.
    if (id === 'folder.delete' || id === 'chat.approval.respond') return route.fulfill({ status: 500, body: 'failed' });
    return route.fallback();
  });
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const edges = Buffer.alloc(8);
  edges.writeUInt32BE(data.length, 0);
  edges.writeUInt32BE(crc32(body), 4);
  return Buffer.concat([edges.subarray(0, 4), body, edges.subarray(4)]);
}

/** A small plain picture, written without any image tool. */
function picture(size) {
  const header = Buffer.from([0, 0, 0, size, 0, 0, 0, size, 8, 2, 0, 0, 0]);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 96)]);
  const rows = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))]);
}

/** One of each thing a page can list, made through Studio's own tools. */
export async function fill(studio, folder) {
  const { ids } = await studio.call('studio.ids.new', { count: 6 });
  const [folderId, brandId, projectId, documentId, pageId, artboardId] = ids;
  await writeFile(join(folder, 'sample.png'), picture(64));
  await studio.importFile(join(folder, 'sample.png'));
  await studio.call('folder.create', { id: folderId, name: 'Drafts', parentId: null });
  await studio.call('brand.create', { id: brandId, name: 'Field Notes', logos: [], palette: [], fonts: [], voice: 'Warm and precise.' });
  await studio.call('project.create', { id: projectId, name: 'Teaser' });
  await studio.call('canvas.document.create', { id: documentId, name: 'Story', pageId, artboardId, preset: 'story' });
}
