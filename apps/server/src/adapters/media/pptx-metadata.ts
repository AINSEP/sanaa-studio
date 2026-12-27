import { open, type FileHandle } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import type { MetadataCleaner } from '../craft/metadata.js';
import { readAt, writePieces, type Piece } from './pieces.js';

const ns = 'http://schemas.openxmlformats.org/';
/** The property parts a presentation may carry, emptied. Their names stay, so no relationship or content type changes. */
const emptied = new Map(Object.entries({
  'docProps/core.xml': '<cp:coreProperties xmlns:cp="' + ns + 'package/2006/metadata/core-properties"/>',
  'docProps/app.xml': '<Properties xmlns="' + ns + 'officeDocument/2006/extended-properties"/>',
  'docProps/custom.xml': '<Properties xmlns="' + ns + 'officeDocument/2006/custom-properties"/>',
}).map(([name, root]) => [name, Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + root)] as const));

/** `data` is either new bytes or where the old compressed bytes sit in the source, so they are never held. */
type Member = { name: Buffer; flags: number; method: number; crc: number; size: number; data: Piece };
const length = (data: Piece) => Buffer.isBuffer(data) ? data.length : data.bytes;

/**
 * Rewrite a PPTX with empty document properties (author, title, company, dates, custom fields). Every other member's
 * compressed bytes are copied as they are; entry dates, extra fields and comments are left out. ZIP64 and encrypted
 * archives are not rewritten.
 */
export const cleanPptx: MetadataCleaner = async ({ source, output }) => {
  const file = await open(source);
  try {
    const members = (await membersOf(file)).map(member => {
      const data = emptied.get(member.name.toString('utf8'));
      return data ? { ...member, method: 0, crc: crc32(data), size: data.length, data } : member;
    });
    await writePieces(output, file, archive(members));
    return output;
  } finally { await file.close(); }
};

/** The end record is at most its own 22 bytes and a 65,535-byte comment from the end. */
async function membersOf(file: FileHandle): Promise<Member[]> {
  const total = (await file.stat()).size;
  const tail = await readAt(file, { position: Math.max(0, total - 65_557), length: Math.min(total, 65_557) });
  const end = tail.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0) throw new Error('No archive directory.');
  const count = tail.readUInt16LE(end + 10);
  const [size, offset] = [tail.readUInt32LE(end + 12), tail.readUInt32LE(end + 16)];
  if (count === 0xffff || offset === 0xffffffff) throw new Error('ZIP64 archives are not rewritten.');
  const directory = await readAt(file, { position: offset, length: size });
  const members: Member[] = [];
  let at = 0;
  for (let index = 0; index < count; index++) {
    members.push(await memberAt(file, { directory, at, total }));
    at += 46 + directory.readUInt16LE(at + 28) + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return members;
}

async function memberAt(file: FileHandle, { directory, at, total }: { directory: Buffer; at: number; total: number }): Promise<Member> {
  const [flags, packed, offset] = [directory.readUInt16LE(at + 8), directory.readUInt32LE(at + 20), directory.readUInt32LE(at + 42)];
  if (directory.readUInt32LE(at) !== 0x02014b50 || flags & 1 || packed === 0xffffffff) throw new Error('This archive member is not rewritten.');
  const local = await readAt(file, { position: offset, length: 30 });
  const start = offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
  if (local.readUInt32LE(0) !== 0x04034b50 || start + packed > total) throw new Error('Damaged archive member.');
  return { name: directory.subarray(at + 46, at + 46 + directory.readUInt16LE(at + 28)), flags: flags & 0x800, method: directory.readUInt16LE(at + 10),
    crc: directory.readUInt32LE(at + 16), size: directory.readUInt32LE(at + 24), data: { start, bytes: packed } };
}

/** Version, flags, method, the date 1980-01-01, CRC and sizes: the fields a local and a central header share. */
function shared({ flags, method, crc, size, data, name }: Member) {
  const fields = Buffer.alloc(26);
  [20, flags, method, 0, 0x21].forEach((value, index) => fields.writeUInt16LE(value, index * 2));
  [crc, length(data), size].forEach((value, index) => fields.writeUInt32LE(value, 10 + index * 4));
  fields.writeUInt16LE(name.length, 22);
  return fields;
}

function archive(members: readonly Member[]): Piece[] {
  const local: Piece[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const member of members) {
    const header = Buffer.concat([Buffer.from('504b0304', 'hex'), shared(member), member.name]);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    shared(member).copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    local.push(header, member.data);
    central.push(entry, member.name);
    offset += header.length + length(member.data);
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(members.length, 8);
  end.writeUInt16LE(members.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return [...local, directory, end];
}
