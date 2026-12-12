import { Refusal, type Asset } from '@sanaa/contracts';

const ascii = (bytes: Buffer, start: number, end: number) => bytes.toString('ascii', start, end);
const prefix = (bytes: Buffer, hex: string) => bytes.subarray(0, hex.length / 2).equals(Buffer.from(hex, 'hex'));

export const signatureBytes = 64 * 1024;

export function mimeType(bytes: Buffer): Asset['mime'] {
  const mime = visual(bytes) ?? audio(bytes) ?? document(bytes);
  if (!mime) throw new Refusal('invalid_input', 'Choose a PNG, JPEG, WebP, MP4, MOV, WebM, audio, PDF, SVG or OpenTimelineIO file.');
  return mime;
}

function visual(bytes: Buffer): Asset['mime'] | undefined {
  if (prefix(bytes, '89504e470d0a1a0a')) return 'image/png';
  if (prefix(bytes, 'ffd8ff')) return 'image/jpeg';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(bytes, 4, 8) === 'ftyp') return isoMedia(bytes);
  if (prefix(bytes, '1a45dfa3')) return 'video/webm';
  return undefined;
}

function isoMedia(bytes: Buffer): Asset['mime'] {
  const brand = ascii(bytes, 8, 12);
  if (brand === 'qt  ') return 'video/quicktime';
  return brand === 'M4A ' || brand === 'M4B ' ? 'audio/mp4' : 'video/mp4';
}

function audio(bytes: Buffer): Asset['mime'] | undefined {
  const container = ascii(bytes, 0, 4);
  if (container === 'RIFF' && ascii(bytes, 8, 12) === 'WAVE') return 'audio/wav';
  if (container === 'FORM' && ['AIFF', 'AIFC'].includes(ascii(bytes, 8, 12))) return 'audio/aiff';
  if (container === 'fLaC') return 'audio/flac';
  if (container === 'OggS') return oggAudio(bytes);
  return framedAudio(bytes);
}

function oggAudio(bytes: Buffer): Asset['mime'] | undefined {
  const offset = 27 + (bytes[26] ?? 0);
  const signature = ascii(bytes, offset, offset + 8);
  if (signature === 'OpusHead' || signature.startsWith('\x01vorbis') || signature.startsWith('\x7fFLAC')) return 'audio/ogg';
  return undefined;
}

function framedAudio(bytes: Buffer): Asset['mime'] | undefined {
  if (ascii(bytes, 0, 3) === 'ID3') return 'audio/mpeg';
  const second = bytes[1] ?? 0;
  if (bytes[0] !== 0xff || (second & 0xe0) !== 0xe0) return undefined;
  if ((second & 0xf6) === 0xf0) return 'audio/aac';
  return (second & 0x06) !== 0 && (second & 0x18) !== 0x08 ? 'audio/mpeg' : undefined;
}

function document(bytes: Buffer): Asset['mime'] | undefined {
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  const text = bytes.subarray(0, signatureBytes).toString('utf8').trimStart();
  const xml = text.replace(/^(?:<\?xml\s[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/, '');
  if (/^<svg(?=[\s/>])/.test(xml)) return 'image/svg+xml';
  if (/^\{\s*"OTIO_SCHEMA"\s*:\s*"Timeline\.1"/.test(text)) return 'application/vnd.otio+json';
  return undefined;
}
