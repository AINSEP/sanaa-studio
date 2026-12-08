import { z } from 'zod';
import { exampleId as sample, id } from '@sanaa/contracts';
export const doc = z.strictObject({ documentId: id });
export const board = doc.extend({ artboardId: id });
export const revision = z.number().int().nonnegative();
export const edit = board.extend({ revision });
export const target = { documentId: sample, artboardId: sample };
export const change = { ...target, revision: 0 };
export const layerTarget = { ...change, id: sample };
