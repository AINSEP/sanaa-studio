import type { DocumentEngine } from '@sanaa/craft/document';
import type { PdfFormat, PdfInspection, PdfJobInput, PdfRead } from '../contracts.js';

export type PdfEngine = DocumentEngine<PdfJobInput, PdfRead, PdfInspection, PdfFormat>;
