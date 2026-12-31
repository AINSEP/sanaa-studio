import { ftypBoxEnd, hasGifSignature, hasJpegSignature, hasPngSignature, hasWebpSignature } from '@jini-ai/core/primitives';
import { pptxMime, psdMime, Refusal, type Asset } from '@sanaa/contracts';
import { followedFrame, frameAtStart, lastFrame } from './audio-frames.js';
import { projectEngine } from './projects.js';
import { designSignature } from './design-signatures.js';
import { svgRoot } from './svg.js';

export const signatureBytes = 64 * 1024;
const webm = Buffer.from('1a45dfa3', 'hex');
const audioBrands = new Set(['M4A ', 'M4B ', 'M4P ']);
const avifBrands = new Set(['avif', 'avis']);
const heifBrands = new Set([...avifBrands, 'mif1', 'msf1', 'heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']);
const text = (bytes: Buffer, start: number, end: number) => bytes.toString('latin1', start, end);

export function mimeType(bytes: Buffer, name?: string): Asset['mime'] {
  const binary = rasterType(bytes) ?? audioType(bytes) ?? movieType(bytes) ?? documentType(bytes, name);
  if (binary) return binary;
  throw new Refusal('invalid_input', 'Choose a supported image (including GIF), video, audio, SVG, PDF, PPTX, PSD, Figma, Penpot, IDML, JSON, XML or Craft project file.');
}

function documentType(bytes: Buffer, name?: string): Asset['mime'] | undefined {
  if (/^%PDF-\d\.\d/.test(text(bytes, 0, 8))) return 'application/pdf';
  if (text(bytes, 0, 4) === '8BPS') return psdMime;
  if (openTimeline(bytes)) return 'application/vnd.otio+json';
  if (projectEngine(bytes, name)) return 'application/x-craft-project';
  if (svgRoot(bytes)) return 'image/svg+xml';
  const design = designSignature(bytes, name);
  if (design) return design;
  if (zipSignature(bytes) && /\.pptx$/i.test(name ?? '')) return pptxMime;
}

export const zipSignature = (bytes: Buffer) => bytes.length >= 4 && bytes.readUInt32LE(0) === 0x04034b50;

function rasterType(bytes: Buffer) {
  const signature = { body: bytes };
  if (hasGifSignature(signature)) return 'image/gif';
  if (hasPngSignature(signature)) return 'image/png';
  if (hasJpegSignature(signature)) return 'image/jpeg';
  if (hasWebpSignature(signature)) return 'image/webp';
  return heifType(bytes);
}

/** HEIF photos share MP4's container. Our image library decodes its AV1 form (AVIF), not its HEVC form (HEIC). */
function heifType(bytes: Buffer) {
  const brands = ftypBrands(bytes);
  if (!heifBrands.has(brands[0] ?? '')) return;
  if (brands.some(brand => avifBrands.has(brand))) return 'image/avif';
  throw new Refusal('invalid_input', 'Sanaa cannot read HEIC or HEIF photos. Convert the photo to JPEG, PNG or AVIF, then import it.');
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
function ftypBrands(bytes: Buffer) {
  if (text(bytes, 4, 8) !== 'ftyp') return [];
  const brands = [text(bytes, 8, 12)];
  if (bytes.length < 16) return brands;
  // A compatible AVIF brand can appear beyond the signature helper's 16-brand window.
  const end = ftypBoxEnd({ body: bytes });
  for (let offset = 16; offset + 4 <= end; offset += 4) brands.push(text(bytes, offset, offset + 4));
  return brands;
}

function hasAudioBrand(bytes: Buffer) {
  const brands = ftypBrands(bytes);
  // A movie names its own major brand first, though it lists M4A among the compatible ones.
  return brands[0] !== 'qt  ' && brands[0] !== 'M4V ' && brands.some(brand => audioBrands.has(brand));
}

/** MP3 files usually open with ID3v2 tags, which some taggers also put in front of AAC or FLAC audio. */
function frameType(bytes: Buffer) {
  if (!tagLength(bytes)) return frameAtStart(bytes);
  const audio = afterTags(bytes);
  // Large cover art keeps the audio beyond what was read.
  if (!audio) return 'audio/mpeg';
  return flacAt(audio) ?? taggedAudio(audio, bytes.length >= signatureBytes);
}

const flacAt = (bytes: Buffer) => text(bytes, 0, 4) === 'fLaC' ? 'audio/flac' : undefined;

/**
 * Real files carry junk after a tag, or state its size a little wrong, and players read them, so search for the audio.
 * Two frames in a row are surer than a lone one right behind the tag, which can be a chance match in junk.
 * A file that goes on past what was read stays an MP3; only one read whole and holding no frame is not audio.
 */
function taggedAudio(audio: Buffer, goesOn: boolean) {
  const found = followedFrame(audio) ?? frameAtStart(audio) ?? (audio.includes('fLaC') ? 'audio/flac' : undefined);
  return found ?? (goesOn ? 'audio/mpeg' : lastFrame(audio));
}

/** What follows the tags and their zero padding, or nothing when the bytes end inside a tag. */
function afterTags(bytes: Buffer) {
  let rest = bytes;
  for (let length = tagLength(rest); length; length = tagLength(rest)) {
    if (length >= rest.length) return;
    rest = rest.subarray(length);
    const start = rest.findIndex(value => value !== 0);
    rest = rest.subarray(start < 0 ? rest.length : start);
  }
  return rest;
}

/** The whole length of the ID3v2 tag at the start, when its version, flags and size bytes are valid. */
function tagLength(bytes: Buffer) {
  if (bytes.length < 10 || text(bytes, 0, 3) !== 'ID3') return;
  const [major = 0, revision = 0, flags = 0, ...size] = bytes.subarray(3, 10);
  if (!tagVersion(major, revision) || flags & 15 || size.some(value => value > 127)) return;
  const body = size.reduce((total, value) => (total << 7) + value, 0);
  return 10 + body + (flags & 16 ? 10 : 0);
}

/** ID3v2.2 to 2.4; no revision byte is ever 255. */
const tagVersion = (major: number, revision: number) => major >= 2 && major <= 4 && revision !== 0xff;
