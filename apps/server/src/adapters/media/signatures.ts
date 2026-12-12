import { pptxMime, Refusal, type Asset } from '@sanaa/contracts';
import { gifHeader } from '../images/gif.js';
import { projectEngine } from './projects.js';
import { designSignature } from './design-signatures.js';
import { svgRoot } from './svg.js';

export const signatureBytes = 64 * 1024;
const png = Buffer.from('89504e470d0a1a0a', 'hex');
const jpeg = Buffer.from('ffd8ff', 'hex');
const webm = Buffer.from('1a45dfa3', 'hex');
const audioBrands = new Set(['M4A ', 'M4B ', 'M4P ']);
const text = (bytes: Buffer, start: number, end: number) => bytes.toString('latin1', start, end);

export function mimeType(bytes: Buffer, name?: string): Asset['mime'] {
  const binary = rasterType(bytes) ?? audioType(bytes) ?? movieType(bytes) ?? documentType(bytes, name);
  if (binary) return binary;
  throw new Refusal('invalid_input', 'Choose a supported image (including GIF), video, audio, SVG, PDF, PPTX, Figma, Penpot, IDML, JSON, XML or Craft project file.');
}

function documentType(bytes: Buffer, name?: string): Asset['mime'] | undefined {
  if (/^%PDF-\d\.\d/.test(text(bytes, 0, 8))) return 'application/pdf';
  if (openTimeline(bytes)) return 'application/vnd.otio+json';
  if (projectEngine(bytes, name)) return 'application/x-craft-project';
  if (svgRoot(bytes)) return 'image/svg+xml';
  const design = designSignature(bytes, name);
  if (design) return design;
  if (zipSignature(bytes) && /\.pptx$/i.test(name ?? '')) return pptxMime;
}

export const zipSignature = (bytes: Buffer) => bytes.length >= 4 && bytes.readUInt32LE(0) === 0x04034b50;

function rasterType(bytes: Buffer) {
  if (gifHeader(bytes)) return 'image/gif';
  if (bytes.subarray(0, 8).equals(png)) return 'image/png';
  if (bytes.subarray(0, 3).equals(jpeg)) return 'image/jpeg';
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'image/webp';
}

function movieType(bytes: Buffer) {
  if (text(bytes, 4, 8) === 'ftyp') return text(bytes, 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (bytes.subarray(0, 4).equals(webm)) return 'video/webm';
}

function audioType(bytes: Buffer) {
  const chunk = text(bytes, 0, 4);
  const form = text(bytes, 8, 12);
  if (['RIFF', 'RF64', 'RIFX'].includes(chunk) && form === 'WAVE') return 'audio/wav';
  if (chunk === 'FORM' && ['AIFF', 'AIFC'].includes(form)) return 'audio/aiff';
  if (chunk === 'fLaC') return 'audio/flac';
  if (chunk === 'OggS') return oggAudio(bytes);
  if (hasAudioBrand(bytes)) return 'audio/mp4';
  return frameType(bytes);
}

function oggAudio(bytes: Buffer) {
  const offset = 27 + (bytes[26] ?? 0);
  const signature = text(bytes, offset, offset + 8);
  if (signature === 'OpusHead' || signature.startsWith('\x01vorbis') || signature.startsWith('\x7fFLAC')) return 'audio/ogg';
}

function openTimeline(bytes: Buffer) {
  return /^\s*\{\s*"OTIO_SCHEMA"\s*:\s*"Timeline\.1"/.test(bytes.toString('utf8'));
}

/** ISO BMFF stores the major brand at 8 and compatible brands after the minor version. */
function hasAudioBrand(bytes: Buffer) {
  const major = text(bytes, 8, 12);
  if (text(bytes, 4, 8) !== 'ftyp' || major === 'qt  ') return false;
  if (audioBrands.has(major)) return true;
  if (bytes.length < 16) return false;
  const end = Math.min(bytes.length, bytes.readUInt32BE(0));
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (audioBrands.has(text(bytes, offset, offset + 4))) return true;
  }
  return false;
}

function frameType(bytes: Buffer) {
  if (bytes.length < 10 || text(bytes, 0, 3) !== 'ID3') return frameAtStart(bytes);
  const size = [...bytes.subarray(6, 10)].reduce((total, value) => (total << 7) + (value & 127), 0);
  const offset = 10 + size + ((bytes.readUInt8(5) & 16) ? 10 : 0);
  return frameAtStart(bytes.subarray(offset)) ?? 'audio/mpeg';
}

function frameAtStart(bytes: Buffer) {
  if (bytes.length < 4 || bytes[0] !== 0xff) return;
  const second = bytes.readUInt8(1);
  const third = bytes.readUInt8(2);
  if ((second & 0xf6) === 0xf0 && ((third >> 2) & 15) < 13) return 'audio/aac';
  if (isMpegFrame(second, third)) return 'audio/mpeg';
}

function isMpegFrame(second: number, third: number) {
  const bitrate = third >> 4;
  return (second & 0xe0) === 0xe0 && (second & 0x18) !== 0x08 && (second & 6) !== 0
    && bitrate > 0 && bitrate < 15 && (third & 12) !== 12;
}
