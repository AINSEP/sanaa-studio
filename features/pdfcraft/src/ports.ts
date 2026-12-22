import type { DocumentEngine } from '@sanaa/craft/document';
import type { PdfFormat, PdfInspection, PdfJobInput } from '../contracts.js';

/** How the host reads Library bytes for the editor and stages bytes for the engine and the Library. */
export type PdfFiles = { read(path: string): Promise<Uint8Array>; write(path: string, bytes: Uint8Array): Promise<void> };
export type PdfEngine = DocumentEngine<PdfJobInput, string, PdfInspection, PdfFormat> & { files?: PdfFiles };
