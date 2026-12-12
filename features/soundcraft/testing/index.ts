import { exampleId } from '@sanaa/contracts';
import type { z } from 'zod';
import { soundToolContracts } from '../contracts.js';

const assetId = exampleId.slice(0, -1) + '2';
const edit = { id: exampleId, assetId };
type ToolContracts = typeof soundToolContracts;

/** Representative requests for contract and tool registration tests. */
export const soundToolExamples = {
  'sound.inspect': { assetId, detail: 'summary' },
  'sound.trim': { ...edit, clip: 1, start: 12_000, end: { seconds: 1.5 } },
  'sound.mix': { ...edit, tracks: [1, 'Vocals'], db: -6.5 },
  'sound.export': { ...edit, format: 'wav', bit_depth: '24', dither: true },
  'sound.run_command': { ...edit, steps: [{ command: soundToolContracts['sound.inspect'].command, params: { detail: 'full' } }] },
} satisfies { [K in keyof ToolContracts]: z.input<ToolContracts[K]['input']> };
