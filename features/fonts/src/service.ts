import { Refusal, fontBytesLimit, fontRecord, requireFound, type FontRecord } from '@sanaa/contracts';
import type { FontDeps, FontFile } from './ports.js';

export function createFonts(deps: FontDeps) {
  const { records, catalog, storage, engine } = deps;
  return {
    async list(input: { after?: string; limit: number }) {
      const rows = await records.list({ ...input, limit: input.limit + 1 });
      const items = rows.slice(0, input.limit);
      return { items, next: rows.length > input.limit ? items.at(-1)?.id : undefined };
    },
    async search({ query, offset, limit }: { query: string; offset: number; limit: number }) {
      const { items, status } = await catalog.browse();
      const needle = query.toLowerCase();
      const matches = items.filter(item => item.name.toLowerCase().includes(needle) || item.key.includes(needle));
      return { items: matches.slice(offset, offset + limit), status,
        next: matches.length > offset + limit ? offset + limit : undefined };
    },
    install: (input: { id: string; key: string } | { id: string; uploadId: string }, cancel?: AbortSignal) =>
      'key' in input ? installFamily(deps, input, cancel)
        : deps.serialize(async () => { cancel?.throwIfAborted(); return importLocal(deps, input); }),
    find: (id: string) => records.get(id),
    async remove({ id }: { id: string }) {
      requireFound(await records.get(id), 'Font not found.');
      // Stop future reads before removing the bytes. An in-flight preview can fall back safely.
      await records.remove(id);
      await storage.remove(id).catch(deps.report);
      return { id };
    },
    async requireFont(id: string) { requireFound(await records.get(id), 'This font is not installed. Choose a font from the local library.'); },
    async outline({ id, text, width }: { id: string; text: string; width?: number }) {
      const entry = await records.get(id);
      const bytes = entry && await storage.read({ id, name: entry.primary });
      return bytes ? engine.outline({ bytes, text, width }) : null;
    },
  };
}

async function installFamily(deps: FontDeps, { id, key }: { id: string; key: string }, cancel?: AbortSignal) {
  const before = await installedFamily(deps, { id, key });
  if (before) return before;
  // The download can take most of a minute, so only the save takes the write lane.
  const { family, files, notice } = await deps.catalog.download(key, cancel);
  cancel?.throwIfAborted();
  const primary = choosePrimary(files);
  for (const file of files) deps.engine.inspect(file.bytes);
  const record: FontRecord = { id, name: family.name, primary, faces: files.map(file => file.name),
    source: { kind: 'catalog', key, license: family.license, licenseFile: notice.name } };
  return deps.serialize(async () => {
    cancel?.throwIfAborted();
    // Ask again: another write may have taken the family or the ID, and publishing replaces the files under the ID.
    return await installedFamily(deps, { id, key }) ?? publish(deps, { record, files: [...files, notice] });
  });
}

/** The answer when there is nothing to save: the family is already installed, or the ID is taken. */
async function installedFamily(deps: FontDeps, { id, key }: { id: string; key: string }) {
  const existing = await deps.records.byCatalog(key);
  if (existing) return existing;
  if (await deps.records.get(id)) throw new Refusal('conflict', 'This font library ID is already in use.');
  return undefined;
}

function choosePrimary(files: FontFile[]) {
  // The full family is retained. Canvas currently renders one upright regular/default face.
  const normal = files.find(file => /-regular\.(ttf|otf)$/i.test(file.name));
  const variable = files.find(file => /\[/.test(file.name) && !/italic|oblique/i.test(file.name));
  const upright = files.find(file => !/italic|oblique/i.test(file.name));
  return (normal ?? variable ?? upright ?? requireFound(files[0], 'This font family has no usable faces.')).name;
}

async function importLocal(deps: FontDeps, { id, uploadId }: { id: string; uploadId: string }) {
  const existing = await deps.records.get(id);
  if (existing?.source.kind === 'local') return existing;
  if (existing) throw new Refusal('conflict', 'This font library ID is already in use.');
  const bytes = await deps.readUpload(uploadId);
  const { name, format } = await inspectUpload(deps, { uploadId, bytes });
  const primary = 'Imported.' + format;
  const result = await publish(deps, { record: { id, name, primary, faces: [primary], source: { kind: 'local', license: null } },
    files: [{ name: primary, bytes }] });
  await deps.releaseUpload(uploadId).catch(deps.report);
  return result;
}

async function inspectUpload(deps: FontDeps, { uploadId, bytes }: { uploadId: string; bytes: Uint8Array }) {
  try {
    if (bytes.byteLength > fontBytesLimit) throw new Refusal('invalid_input', 'Choose a font file under 256 MiB.');
    return deps.engine.inspect(bytes);
  } catch (error) {
    // A refused file can never be installed, so its staged copy has no further use.
    if (error instanceof Refusal) await deps.releaseUpload(uploadId).catch(deps.report);
    throw error;
  }
}

async function publish(deps: FontDeps, input: { record: FontRecord; files: FontFile[] }) {
  const record = fontRecord.parse(input.record);
  // Callers found no row for this ID, so stored files under it are left over from an install that stopped early.
  await deps.storage.remove(record.id);
  await deps.storage.save({ id: record.id, files: input.files });
  try {
    if (!await deps.records.insert(record)) throw new Refusal('conflict', 'Another font already uses this library ID or catalog family.');
    return record;
  } catch (error) {
    await deps.storage.remove(record.id).catch(deps.report);
    throw error;
  }
}
