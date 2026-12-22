import type { FileHandle } from 'node:fs/promises';
import { openLazyZip, type LazyZipArchive, type LazyZipEntry } from '@jini-ai/plugins/host/node/archive-reader';
import * as decoder from 'yauzl';

export { ZipSourceReadError as ArchiveReadFailure } from '@jini-ai/plugins/host/node/archive-reader';

export type ArchiveEntry = Pick<LazyZipEntry, 'fileName' | 'compressionMethod' | 'externalFileAttributes' | 'encrypted' | 'stream'>;
type Archive = Omit<LazyZipArchive, 'entries'> & { entries(): AsyncIterable<ArchiveEntry> };

export function readZip(source: string): Promise<Archive> {
  return openLazyZip({ source, decoder });
}

/** Read the same open file the Library checked. The caller retains ownership of its file handle. */
export function readOpenZip(source: FileHandle, bytes: number): Promise<Archive> {
  return openLazyZip({ source, decoder }, { checkedByteLength: bytes });
}
