import { Readable } from 'node:stream';
import type { FileHandle } from 'node:fs/promises';
import { fromRandomAccessReaderPromise, openPromise, RandomAccessReader, type ZipFile } from 'yauzl';

export type ArchiveEntry = {
  fileName: string;
  compressionMethod: number;
  externalFileAttributes: number;
  encrypted: boolean;
  stream(): Promise<Readable>;
};
type Archive = { entryCount: number; entries(): AsyncIterable<ArchiveEntry>; close(): void };

export class ArchiveReadFailure extends Error {
  constructor(cause: unknown) { super('Could not read the archive file.', { cause }); }
}

const options = { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true, decodeStrings: true };

export async function readZip(source: string): Promise<Archive> {
  return archive(await openPromise(source, options));
}

/** Read the same open file the Library checked. The caller retains ownership of its file handle. */
export async function readOpenZip(file: FileHandle, bytes: number): Promise<Archive> {
  const reader = new class extends RandomAccessReader {
    override _readStreamForRange(start: number, end: number) {
      return Readable.from(readRange(file, start, end));
    }
  }();
  return archive(await fromRandomAccessReaderPromise(reader, bytes, options));
}

function archive(zip: ZipFile): Archive {
  return {
    entryCount: zip.entryCount,
    async *entries() {
      for await (const entry of zip.eachEntry()) {
        const { fileName, compressionMethod, externalFileAttributes } = entry;
        yield { fileName, compressionMethod, externalFileAttributes, encrypted: entry.isEncrypted(),
          stream: () => zip.openReadStreamPromise(entry) };
      }
    },
    close: () => zip.close(),
  };
}

/** ZIP range streams do not own the file handle. */
async function* readRange(file: FileHandle, start: number, end: number) {
  for (let offset = start; offset < end;) {
    const buffer = Buffer.alloc(Math.min(end - offset, 64 * 1024));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset).catch(error => {
      throw new ArchiveReadFailure(error);
    });
    if (bytesRead === 0) break;
    offset += bytesRead;
    yield buffer.subarray(0, bytesRead);
  }
}
