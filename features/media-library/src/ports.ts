import type { Asset, Clock, FileRef, Folder, Probe, Records } from '@sanaa/contracts';

export type ImportedFile = Pick<Asset, 'blob' | 'mime' | 'bytes' | 'probe'> & { provenance?: Asset['provenance'] };

export interface LibraryFiles {
  accept(uploadId: string): Promise<ImportedFile>;
  locate(asset: Asset): FileRef;
  release?(uploadId: string): Promise<void>;
}
export type LibraryDeps = { assets: Records<Asset>; folders: Records<Folder>; files: LibraryFiles; clock: Clock };
export type DerivedAsset = Pick<Asset, 'id' | 'name' | 'blob' | 'mime' | 'bytes' | 'provenance'> & { probe: Probe };
