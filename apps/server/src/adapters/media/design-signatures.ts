import { extname } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { Asset } from '@sanaa/contracts';

const namedArchive: Record<string, Asset['mime']> = { '.fig': 'application/x-figma', '.penpot': 'application/x-penpot' };

export function designSignature(bytes: Buffer, name?: string): Asset['mime'] | undefined {
  if (bytes.subarray(0, 8).toString() === 'fig-kiwi') return 'application/x-figma';
  const extension = extname(name ?? '').toLowerCase();
  // ZIP writers choose the entry order. When the first entry says nothing, checkZipDocument verifies the directory.
  if (bytes.length >= 30 && bytes.readUInt32LE(0) === 0x04034b50) return zipDesign(bytes) ?? namedArchive[extension];
  const text = bytes.toString('utf8').trimStart();
  if (extension === '.json' && /^[{["0-9tfn-]/.test(text)) return 'application/json';
  const xml = text.replace(/^(?:<\?xml\s[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/, '');
  if (extension === '.xml' && /^<[A-Za-z_][\w:.-]*[\s/>]/.test(xml)) return 'application/xml';
}

function zipDesign(bytes: Buffer): Asset['mime'] | undefined {
  if (bytes.readUInt16LE(6) & 1) return undefined;
  const endOfName = 30 + bytes.readUInt16LE(26);
  const name = bytes.toString('utf8', 30, endOfName);
  const start = endOfName + bytes.readUInt16LE(28);
  const method = bytes.readUInt16LE(8);
  if (name === 'canvas.fig' && method === 0 && bytes.toString('ascii', start, start + 8) === 'fig-kiwi') return 'application/x-figma';
  const idml = 'application/vnd.adobe.indesign-idml-package';
  if (name === 'mimetype' && method === 0 && entryBytes({ bytes, start }).toString() === idml) return idml;
  if (name === 'manifest.json') return penpot(entryBytes({ bytes, start }), method);
}

function entryBytes({ bytes, start }: { bytes: Buffer; start: number }) {
  return bytes.subarray(start, start + bytes.readUInt32LE(18));
}

function penpot(bytes: Buffer, method: number): Asset['mime'] | undefined {
  try {
    const metadata = method === 8 ? inflateRawSync(bytes, { maxOutputLength: 64 * 1024 }) : bytes;
    if ((method === 0 || method === 8) && /"type"\s*:\s*"penpot\/export-files"/u.test(metadata.toString('utf8'))) return 'application/x-penpot';
  } catch { /* A malformed or oversized manifest is not a recognized signature. */ }
}
