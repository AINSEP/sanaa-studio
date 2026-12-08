import type { Brand, CanvasDocument } from '@sanaa/contracts';

export type BrandTarget = { documentId: string; artboardId: string; revision: number; layerIds?: string[] };
export type BrandQuery = { after?: string; limit: number };

export interface BrandRepo {
  get(id: string): Promise<Brand | undefined>;
  list(input: BrandQuery): Promise<Brand[]>;
  insert(value: Brand): Promise<boolean>;
  replace(value: Brand, options: { revision: number }): Promise<boolean>;
  remove(input: { id: string; revision: number }): Promise<boolean>;
  activeId(): Promise<string | null>;
  setActive(id: string | null): Promise<void>;
}
export interface BrandCanvas {
  apply(input: BrandTarget & { color?: string; fontId?: string }): Promise<CanvasDocument>;
}
export type BrandDeps = {
  brands: BrandRepo; canvas: BrandCanvas;
  requireLogo(id: string): Promise<void>;
  requireFont(id: string): Promise<void>;
};
