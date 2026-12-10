import { crc32 } from 'node:zlib';

/**
 * One entry of a test zip. Names are written exactly as given, so tests can craft unsafe ones. `mode` is the Unix mode
 * stored in the external attributes (file type included); `flags` is the general purpose bit field (bit 0 = encrypted).
 */
export type ZipEntry = { name: string; data?: string | Buffer; mode?: number; flags?: number; method?: number };

const madeByUnix = (3 << 8) | 30;

/** Build a small, uncompressed zip archive in memory for installer tests. */
export function zipArchive(entries: readonly ZipEntry[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.from(entry.data ?? '');
    const fields = { flags: (entry.flags ?? 0) | 0x800, method: entry.method ?? 0, crc: crc32(data), size: data.length, nameLength: name.length };
    const local = Buffer.concat([localHeader(fields), name, data]);
    centrals.push(Buffer.concat([centralHeader(fields, { mode: entry.mode ?? (entry.name.endsWith('/') ? 0o40755 : 0o100644), offset }), name]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  return Buffer.concat([...locals, directory, endRecord({ count: entries.length, size: directory.length, offset })]);
}

type Fields = { flags: number; method: number; crc: number; size: number; nameLength: number };

function localHeader(fields: Fields) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(fields.flags, 6);
  header.writeUInt16LE(fields.method, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(0x21, 12);
  header.writeUInt32LE(fields.crc, 14);
  header.writeUInt32LE(fields.size, 18);
  header.writeUInt32LE(fields.size, 22);
  header.writeUInt16LE(fields.nameLength, 26);
  header.writeUInt16LE(0, 28);
  return header;
}

function centralHeader(fields: Fields, placement: { mode: number; offset: number }) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(madeByUnix, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(fields.flags, 8);
  header.writeUInt16LE(fields.method, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt16LE(0x21, 14);
  header.writeUInt32LE(fields.crc, 16);
  header.writeUInt32LE(fields.size, 20);
  header.writeUInt32LE(fields.size, 24);
  header.writeUInt16LE(fields.nameLength, 28);
  header.writeUInt32LE(((placement.mode & 0xffff) << 16) >>> 0, 38);
  header.writeUInt32LE(placement.offset, 42);
  return header;
}

function endRecord(directory: { count: number; size: number; offset: number }) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(directory.count, 8);
  record.writeUInt16LE(directory.count, 10);
  record.writeUInt32LE(directory.size, 12);
  record.writeUInt32LE(directory.offset, 16);
  return record;
}
