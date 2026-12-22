import type { Asset, Clock, FileRef, Folder, Probe, Records } from '@sanaa/contracts';

type ImportedFile = Pick<Asset, 'blob' | 'mime' | 'bytes' | 'probe'> & { provenance?: Asset['provenance'] };

export interface LibraryFiles {
  accept(uploadId: string): Promise<ImportedFile>;
  locate(asset: Asset): FileRef;
  release?(uploadId: string): Promise<void>;
}
/** Draws an image or SVG file as a base64 PNG no larger than maxSize on its long edge. */
export interface LibraryImages { png(file: FileRef, maxSize: number): Promise<string> }
export type LibraryDeps = { assets: Records<Asset>; folders: Records<Folder>; files: LibraryFiles; images: LibraryImages; clock: Clock };
export type DerivedAsset = Pick<Asset, 'id' | 'name' | 'blob' | 'mime' | 'bytes' | 'provenance'> & { probe: Probe };
