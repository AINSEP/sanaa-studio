import { Refusal } from '@sanaa/contracts';
import { ContainerFault, startsWith } from './faults.js';
import { gifHeader, gifLeaks, scrubGif } from './gif.js';
import { jpegLeaks, scrubJpeg } from './jpeg.js';
import { pngLeaks, scrubPng } from './png.js';
import { scrubWebp, webpLeaks } from './webp.js';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'gif';
type Handler = { scrub(bytes: Buffer, dropExif: boolean): Buffer; leaks(bytes: Buffer): string[] };
const handlers: Readonly<Record<ImageFormat, Handler>> = {
  gif: { scrub: scrubGif, leaks: gifLeaks },
  jpeg: { scrub: scrubJpeg, leaks: jpegLeaks },
  png: { scrub: scrubPng, leaks: pngLeaks },
  webp: { scrub: scrubWebp, leaks: webpLeaks },
};
const unreadable = 'Sanaa could not read this edited image to remove its location data, so it was not saved.';
const stuck = 'Sanaa could not remove the location data from this edited image, so it was not saved.';

/** The format of image bytes from their signature, or `undefined` for anything else. */
export function imageFormat(bytes: Buffer): ImageFormat | undefined {
  if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (gifHeader(bytes)) return 'gif';
  return startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WEBP') ? 'webp' : undefined;
}

/**
 * A copy of an image with its location data removed. Each format keeps only an allowlist: what decodes the image, its
 * colour profile and a scrubbed EXIF block (capture time, camera settings, orientation); GPS, maker notes, XMP, IPTC,
 * comments, unknown segments or chunks and trailing data all go. The pixels are never decoded or re-encoded. The
 * result is parsed again against the same allowlists and must hold nothing else; if it does, the scrub is repeated with
 * every EXIF block dropped. Refuses (`invalid_input`) when the container cannot be read or the result still leaks.
 */
export function removeLocation(bytes: Buffer, format: ImageFormat): Buffer {
  const handler = handlers[format];
  for (const dropExif of [false, true]) {
    const result = scrub(handler, bytes, dropExif);
    if (!handler.leaks(result).length) return result;
  }
  throw new Refusal('invalid_input', stuck);
}

/** What location metadata an image still holds, for checks and tests. An unreadable image counts as a leak. */
export function locationLeaks(bytes: Buffer, format: ImageFormat): string[] {
  return handlers[format].leaks(bytes);
}

function scrub(handler: Handler, bytes: Buffer, dropExif: boolean) {
  try { return handler.scrub(bytes, dropExif); }
  catch (error) {
    if (error instanceof ContainerFault || error instanceof RangeError) throw new Refusal('invalid_input', unreadable);
    throw error;
  }
}
