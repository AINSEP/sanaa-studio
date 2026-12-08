import type { Asset, Clock, FileRef, Folder, Probe, Records } from '@sanaa/contracts';

export interface LibraryFiles {
  accept(uploadId: string): Promise<Pick<Asset, 'blob' | 'mime' | 'bytes' | 'probe'>>;
  locate(asset: Asset): FileRef;
  release?(uploadId: string): Promise<void>;
}
export type LibraryDeps = { assets: Records<Asset>; folders: Records<Folder>; files: LibraryFiles; clock: Clock };
export type DerivedAsset = Pick<Asset, 'id' | 'name' | 'blob' | 'mime' | 'bytes' | 'provenance'> & { probe: Probe };
