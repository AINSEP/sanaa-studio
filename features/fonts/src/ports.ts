import type { CatalogFamily, CatalogResult, FontFormat, FontLicenseFile, FontRecord, TextOutline } from '@sanaa/contracts';

export type FontFile = { name: string; bytes: Uint8Array };
export type CatalogPackage = {
  family: CatalogFamily; files: FontFile[]; notice: { name: FontLicenseFile; bytes: Uint8Array };
};
export interface FontCatalog {
  browse(): Promise<{ items: CatalogFamily[]; status: CatalogResult['status'] }>;
  download(key: string, cancel?: AbortSignal): Promise<CatalogPackage>;
}
export interface FontStorage {
  save(input: { id: string; files: FontFile[] }): Promise<void>;
  read(input: { id: string; name: string }): Promise<Uint8Array | undefined>;
  remove(id: string): Promise<void>;
}
export interface FontEngine {
  inspect(bytes: Uint8Array): { name: string; format: FontFormat };
  /**
   * Path data in ems, with letters the font lacks in the default typeface. A `width`, as a multiple of the font size,
   * breaks lines to fit it in the typefaces that draw them.
   */
  outline(input: { bytes: Uint8Array; text: string; width?: number }): TextOutline;
}
export interface FontRepo {
  get(id: string): Promise<FontRecord | undefined>;
  byCatalog(key: string): Promise<FontRecord | undefined>;
  list(input: { after?: string; limit: number }): Promise<FontRecord[]>;
  insert(record: FontRecord): Promise<boolean>;
  remove(id: string): Promise<void>;
}
export type FontDeps = {
  catalog: FontCatalog; storage: FontStorage; engine: FontEngine; records: FontRepo;
  readUpload(id: string): Promise<Uint8Array>;
  releaseUpload(id: string): Promise<void>;
  report(error: unknown): void;
  /** Runs a library write in Studio's write lane. Work already holding the lane must never install a font, or it waits for itself. */
  serialize<T>(work: () => Promise<T>): Promise<T>;
};
