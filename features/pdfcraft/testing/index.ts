import catalog from '../catalog/0.23.2.json' with { type: 'json' };

/** A recorded response from the pinned engine's command registry, for tests that run without PdfCraft. */
export const pdfcraftCatalog: {
  readonly engine: string;
  readonly version: string;
  readonly commands: readonly { readonly id: string; readonly label: string; readonly params: object | null }[];
} = catalog;
