import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fontFilename, fontLicenseFile, id } from '@sanaa/contracts';

type Bundle = { id: string; files: { name: string; bytes: Uint8Array }[] };
const filename = fontFilename.or(fontLicenseFile);

export function createDiskFontStorage(root: string) {
  const directory = (key: string) => join(root, id.parse(key));
  return {
    async save(bundle: Bundle) { await publish(root, { directory: directory(bundle.id), files: bundle.files }); },
    async read({ id, name }: { id: string; name: string }) {
      try { return await readFile(join(directory(id), filename.parse(name))); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
    },
    async remove(id: string) { await rm(directory(id), { force: true, recursive: true }); },
  };
}
async function publish(root: string, { directory, files }: { directory: string; files: Bundle['files'] }) {
  await mkdir(root, { mode: 0o700, recursive: true });
  const staging = await mkdtemp(join(root, '.install-'));
  try {
    for (const file of files) await writeFile(join(staging, filename.parse(file.name)), file.bytes, { mode: 0o600, flag: 'wx', flush: true });
    // Nothing sees a partly installed family or a font separated from its license, nor does a power cut leave one.
    await rename(staging, directory);
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}
