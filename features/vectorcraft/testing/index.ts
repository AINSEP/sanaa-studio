import { exampleId } from '@sanaa/contracts';
import type { z } from 'zod';
import type { convertInput } from '../contracts.js';

/** A Library-backed source and a separate ID for the job and its new asset. */
export const vectorJobTarget: Pick<z.input<typeof convertInput>, 'assetId' | 'id'> = {
  assetId: exampleId,
  id: '00000000-0000-4000-8000-000000000002',
};
