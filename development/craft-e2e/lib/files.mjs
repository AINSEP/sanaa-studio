import { readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const out = resolve(process.env.CRAFT_E2E_OUT || fileURLToPath(new URL('../out/', import.meta.url)));
export const repository = fileURLToPath(new URL('../../../', import.meta.url));
export const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

export async function writeJson(path, data) {
  const temporary = path + '.tmp';
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  await rename(temporary, path);
}

export async function readOptional(path, read = readJson) {
  try { return await read(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

export function describe(error) {
  return error instanceof Error ? error.message : String(error);
}
