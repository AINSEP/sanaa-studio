import { chmod, mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ArchiveReadFailure, readZip, type ArchiveEntry } from '../zip.js';
import { Refusal } from '@sanaa/contracts';
import { writeAll } from './files.js';
import { tarEntries, type EngineEntry } from './tar.js';

/** The most entries an archive may hold, and the most bytes its files may write once unpacked. */
export type UnpackLimits = { entries: number; bytes: number };

export type UnpackRequest = {
  archive: string;
  format: 'zip' | 'tar.gz';
  /** An empty folder; the contents of the archive's top folder are written straight into it. */
  target: string;
  /** The one top folder every entry must sit in. */
  root: string;
  /** The program's name inside the top folder: the only file written executable. */
  executable: string;
  /** The program's file mode; an archive of plain files sets it to 0644. */
  programMode?: number;
  signal: AbortSignal;
  limits: UnpackLimits;
};

type Item = { kind: 'file' | 'directory'; relative: string };
const fileType = 0o170000;
const regularFile = 0o100000;
const directory = 0o040000;
const refuse = (detail: string) => new Refusal('invalid_input', 'The engine archive is not safe to unpack: ' + detail + '.');

/**
 * Unpack a verified engine archive, one entry at a time. Every name must be a plain relative path inside the
 * expected top folder: no absolute paths, drive letters, backslashes, `.` or `..` segments, duplicates or names that
 * differ only by case. Symlinks, devices and encrypted entries are refused. The entry count is capped, and so are the
 * bytes actually written (not the sizes the headers claim). Archive permissions are ignored: files get 0644 and only the
 * program gets 0755. Directories are created as needed; nothing outside `target` is touched.
 */
export async function unpack(request: UnpackRequest) {
  try { await unpackEntries(request); }
  catch (error) { throw request.signal.aborted ? request.signal.reason : damaged(error); }
}

/**
 * yauzl reports a malformed archive (a bad name, a wrong size, a broken directory) with a plain `Error`, and zlib
 * reports broken compressed data with a `Z_*` code. Both become a refusal; file system errors (which carry another
 * `code`) and Sanaa's own refusals pass through unchanged.
 */
function damaged(error: unknown) {
  if (error instanceof ArchiveReadFailure && error.cause !== undefined) return error.cause;
  if (error instanceof Refusal || !(error instanceof Error)) return error;
  const code = (error as NodeJS.ErrnoException).code;
  if (code !== undefined && !code.startsWith('Z_')) return error;
  return refuse('it is damaged or malformed');
}

async function unpackEntries(request: UnpackRequest) {
  const names = new Map<string, Item>();
  let written = 0;
  let count = 0;
  for await (const entry of archiveEntries(request)) {
    request.signal.throwIfAborted();
    if (++count > request.limits.entries) throw refuse('it holds too many files');
    const item = classify(entry, request.root);
    remember(names, item);
    written += await place({ entry, item }, request, request.limits.bytes - written);
  }
  const program = names.get(fold(request.executable));
  if (program?.kind !== 'file' || program.relative !== request.executable) throw refuse('the program is missing');
}

async function* archiveEntries(request: UnpackRequest): AsyncGenerator<EngineEntry> {
  if (request.format === 'tar.gz') {
    yield* tarEntries(request.archive, request.signal);
    return;
  }
  const zip = await readZip(request.archive);
  try {
    if (zip.entryCount > request.limits.entries) throw refuse('it holds too many files');
    for await (const entry of zip.entries()) {
      if (entry.encrypted) throw refuse('it holds encrypted files');
      if (entry.compressionMethod !== 0 && entry.compressionMethod !== 8) throw refuse('it uses an unsupported compression method');
      const kind = entry.fileName.endsWith('/') ? 'directory' : 'file';
      checkType(entry, kind);
      yield { name: entry.fileName, kind, stream: entry.stream };
    }
  } finally {
    await zip.close();
  }
}

/** Check the name and return its path inside the top folder. */
function classify({ name, kind }: EngineEntry, root: string): Item {
  const segments = segmentsOf(name);
  const relative = segments.slice(1).join('/');
  if (segments[0] !== root || (kind === 'file' && !relative)) throw refuse('a file is outside the expected folder');
  return { kind, relative };
}

/** Split a name into plain segments, refusing anything that could point outside the target folder. */
function segmentsOf(name: string) {
  const plain = !/[\\:\0]/.test(name) && !name.startsWith('/');
  const segments = (name.endsWith('/') ? name.slice(0, -1) : name).split('/');
  if (!plain || segments.some(segment => segment === '' || /[. ]$/.test(segment) || segment.length > 255)) throw refuse('a file name is not a plain relative path');
  return segments;
}

/** The Unix file type in the external attributes, when the archive records one, must agree with the name. */
function checkType(entry: ArchiveEntry, kind: Item['kind']) {
  const type = (entry.externalFileAttributes >>> 16) & fileType;
  if (type === 0) return;
  if (type === regularFile && kind === 'file') return;
  if (type === directory && kind === 'directory') return;
  throw refuse('it holds a link or a special file');
}

function fold(path: string) { return path.normalize('NFC').toLowerCase(); }

/**
 * Record an entry and the folders above it. A second entry for the same path, or one that differs only by case or
 * Unicode normalization (which would land on the same file on macOS), is refused. A folder may be named more than
 * once, but never as a file.
 */
function remember(names: Map<string, Item>, item: Item) {
  if (!item.relative) return;
  const parts = item.relative.split('/');
  parts.forEach((_, index) => {
    const relative = parts.slice(0, index + 1).join('/');
    const kind = index === parts.length - 1 ? item.kind : 'directory';
    const prior = names.get(fold(relative));
    if (prior && (prior.relative !== relative || prior.kind !== kind)) throw refuse('two files share a name');
    if (prior && kind === 'file') throw refuse('two files share a name');
    names.set(fold(relative), { kind, relative });
  });
}

type Placement = { entry: EngineEntry; item: Item };

/** Create a folder, or stream a file into a new file and return the bytes written. */
async function place({ entry, item }: Placement, request: UnpackRequest, budget: number) {
  const path = join(request.target, item.relative);
  if (item.kind === 'directory') {
    await mkdir(path, { recursive: true, mode: 0o755 });
    return 0;
  }
  await mkdir(dirname(path), { recursive: true, mode: 0o755 });
  const mode = item.relative === request.executable ? request.programMode ?? 0o755 : 0o644;
  const file = await open(path, 'wx', mode);
  let bytes = 0;
  try {
    for await (const chunk of await entry.stream()) {
      request.signal.throwIfAborted();
      bytes += chunk.length;
      if (bytes > budget) throw refuse('it unpacks to more than ' + Math.round(request.limits.bytes / 1_000_000) + ' MB');
      await writeAll(file, chunk);
    }
  } finally {
    await file.close();
  }
  await chmod(path, mode);
  return bytes;
}
