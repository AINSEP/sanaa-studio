/** A metadata block (EXIF) that cannot be edited safely. The container code drops the whole block instead. */
export class MetadataFault extends Error {}
/** An image container (JPEG, PNG or WebP structure) that cannot be read safely. The edit is refused. */
export class ContainerFault extends Error {}

/** The offset of the TIFF header in an EXIF payload, which some writers prefix with the JPEG `Exif\0\0` marker. */
export function tiffStart(payload: Buffer) {
  return payload.toString('latin1', 0, 6) === 'Exif\0\0' ? 6 : 0;
}

/** Whether `bytes` holds `text` (Latin-1) at `at`. */
export function startsWith(bytes: Buffer, at: number, text: string) {
  return bytes.toString('latin1', at, at + text.length) === text;
}

/** Caps on the work one image can ask for: segments or chunks per container, and EXIF blocks per image. */
export const limits = { pieces: 16_384, exifBlocks: 8 } as const;
