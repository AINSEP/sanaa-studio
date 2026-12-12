import { extname } from 'node:path';

const zipMime = new Map([
  ['application/vnd.designcraft+zip', 'designcraft'],
  ['application/vnd.storyteller.deckcraft+zip', 'deckcraft'],
]);
const zipSignatures: Readonly<Record<string, { engine: string; entry: RegExp }>> = {
  '.figcraft': { engine: 'figcraft', entry: /^document\.json$/ },
  '.tcraft': { engine: 'texturecraft', entry: /^project\.json$/ },
  '.pcraft': { engine: 'photocraft', entry: /^(manifest\.json$|tiles\/|blobs\/|thumb\.png$|composite\/)/ },
  '.scraftz': { engine: 'soundcraft', entry: /^(Audio Files\/|[^/]+\.scraft$)/ },
  '.mcraft': { engine: 'materialcraft', entry: /^package\.sbs$/ },
};

/** Native project signatures from the Craft format writers. Generic ZIP entry names also need the native extension. */
export function projectEngine(bytes: Buffer, name?: string) {
  const extension = extname(name ?? '').toLowerCase();
  if (bytes.length >= 30 && bytes.readUInt32LE(0) === 0x04034b50) return zipEngine(bytes, extension);
  return structuredEngine(bytes.toString('utf8'), extension);
}

function structuredEngine(text: string, extension: string) {
  if (/^\s*\{\s*"format"\s*:\s*"vectorcraft"\s*,/.test(text)) return 'vectorcraft';
  if (/^\s*\{\s*"schema_version"\s*:\s*\d+\s*,\s*"generator"\s*:\s*"FilmCraft\b/.test(text)) return 'filmcraft';
  if (extension === '.fcproj' && /^\s*\{\s*"schema_version"\s*:\s*\d+\s*,\s*"project"\s*:/.test(text)) return 'filmcraft';
  return namedProject(text, extension);
}

function namedProject(text: string, extension: string) {
  if (extension === '.ecproj' && /^\s*\{/.test(text) && /"savedBy"\s*:\s*"\d/.test(text) && /"schema"\s*:\s*\d/.test(text)) return 'effectcraft';
  if (extension === '.scraft' && /^\s*\{\s*"format_version"\s*:\s*\d+\s*,\s*"name"\s*:/.test(text)) return 'soundcraft';
  if (extension === '.sbs' && /^(?:\s*<\?xml[^>]*\?>)?\s*<package[\s>]/.test(text) && /<formatVersion\s/.test(text)) return 'materialcraft';
}

function zipEngine(bytes: Buffer, extension: string) {
  const nameEnd = 30 + bytes.readUInt16LE(26);
  if (nameEnd > bytes.length) return;
  const entry = bytes.toString('utf8', 30, nameEnd);
  if (entry === 'mimetype') return zipMime.get(storedMime(bytes, nameEnd));
  const signature = zipSignatures[extension];
  return signature?.entry.test(entry) ? signature.engine : undefined;
}

function storedMime(bytes: Buffer, nameEnd: number) {
  if (bytes.readUInt16LE(8) !== 0 || bytes.readUInt16LE(6) & 1) return '';
  const start = nameEnd + bytes.readUInt16LE(28);
  const end = start + bytes.readUInt32LE(18);
  return end <= bytes.length ? bytes.toString('ascii', start, end) : '';
}
