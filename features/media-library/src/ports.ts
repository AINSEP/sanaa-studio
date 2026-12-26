import type { Asset, Clock, FileRef, Folder, Probe, Records } from '@sanaa/contracts';

type ImportedFile = Pick<Asset, 'blob' | 'mime' | 'bytes' | 'probe'> & { provenance?: Asset['provenance'] };

export interface LibraryFiles {
  accept(uploadId: string): Promise<ImportedFile>;
  locate(asset: Asset): FileRef;
  release?(uploadId: string): Promise<void>;
}
/** Draws an image or SVG file as a base64 PNG no larger than maxSize on its long edge. */
export interface LibraryImages {
  png(file: FileRef, maxSize: number): Promise<string>;
  /** A JPEG card picture of a PSD, read from what the file already holds; undefined when it holds none. */
  psdPreview(file: FileRef): Promise<Buffer | undefined>;
}
export type LibraryDeps = { assets: Records<Asset>; folders: Records<Folder>; files: LibraryFiles; images: LibraryImages; clock: Clock;
  /** `name`, or the first numbered form of it that no item uses. A store without it keeps every name as asked. */
  freeName?(name: string): Promise<string> };
export type DerivedAsset = Pick<Asset, 'id' | 'name' | 'blob' | 'mime' | 'bytes' | 'provenance'> & { probe: Probe };
