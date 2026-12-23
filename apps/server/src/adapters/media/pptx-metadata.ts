import { readFile, writeFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import type { MetadataCleaner } from '../craft/metadata.js';

const ns = 'http://schemas.openxmlformats.org/';
/** The property parts a presentation may carry, emptied. Their names stay, so no relationship or content type changes. */
const emptied = new Map(Object.entries({
  'docProps/core.xml': '<cp:coreProperties xmlns:cp="' + ns + 'package/2006/metadata/core-properties"/>',
  'docProps/app.xml': '<Properties xmlns="' + ns + 'officeDocument/2006/extended-properties"/>',
  'docProps/custom.xml': '<Properties xmlns="' + ns + 'officeDocument/2006/custom-properties"/>',
}).map(([name, root]) => [name, Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + root)] as const));

type Member = { name: Buffer; flags: number; method: number; crc: number; size: number; data: Buffer };

/**
 * Rewrite a PPTX with empty document properties (author, title, company, dates, custom fields). Every other member's
 * compressed bytes are copied as they are; entry dates, extra fields and comments are left out. ZIP64 and encrypted
 * archives are not rewritten.
 */
export const cleanPptx: MetadataCleaner = async ({ source, output }) => {
  const members = membersOf(await readFile(source)).map(member => {
    const data = emptied.get(member.name.toString('utf8'));
    return data ? { ...member, method: 0, crc: crc32(data), size: data.length, data } : member;
  });
  await writeFile(output, archive(members), { flag: 'wx', mode: 0o600 });
  return output;
};

function membersOf(zip: Buffer): Member[] {
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0) throw new Error('No archive directory.');
  const count = zip.readUInt16LE(end + 10);
  const members: Member[] = [];
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error('ZIP64 archives are not rewritten.');
  for (let index = 0; index < count; index++) {
    members.push(memberAt(zip, at));
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return members;
}

function memberAt(zip: Buffer, at: number): Member {
  const [flags, packed, offset] = [zip.readUInt16LE(at + 8), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 42)];
  if (zip.readUInt32LE(at) !== 0x02014b50 || flags & 1 || packed === 0xffffffff) throw new Error('This archive member is not rewritten.');
  const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
  if (zip.readUInt32LE(offset) !== 0x04034b50 || start + packed > zip.length) throw new Error('Damaged archive member.');
  return { name: zip.subarray(at + 46, at + 46 + zip.readUInt16LE(at + 28)), flags: flags & 0x800, method: zip.readUInt16LE(at + 10),
    crc: zip.readUInt32LE(at + 16), size: zip.readUInt32LE(at + 24), data: zip.subarray(start, start + packed) };
}

/** Version, flags, method, the date 1980-01-01, CRC and sizes: the fields a local and a central header share. */
function shared({ flags, method, crc, size, data, name }: Member) {
  const fields = Buffer.alloc(26);
  [20, flags, method, 0, 0x21].forEach((value, index) => fields.writeUInt16LE(value, index * 2));
  [crc, data.length, size].forEach((value, index) => fields.writeUInt32LE(value, 10 + index * 4));
  fields.writeUInt16LE(name.length, 22);
  return fields;
}

function archive(members: readonly Member[]) {
  const local: Buffer[] = [];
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
    offset += header.length + member.data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(members.length, 8);
  end.writeUInt16LE(members.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
