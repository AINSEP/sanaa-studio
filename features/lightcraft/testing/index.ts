import { exampleId } from '@sanaa/contracts';
import type { z } from 'zod';
import { lightcraftToolContracts } from '../contracts.js';

const source = { assetId: exampleId };
const target = { ...source, id: '00000000-0000-4000-8000-000000000002' };
const values = { 'light.exposure': 0.5, 'color.saturation': -15 };

export const lightcraftExamples = {
  'light.inspect': source,
  'light.apply': { ...target, values },
  'light.export': { ...target, format: 'png', longEdge: 800 },
  'light.run_command': { ...target, steps: [{ command: lightcraftToolContracts['light.apply'].command, params: { values } }] },
} satisfies { [K in keyof typeof lightcraftToolContracts]: z.input<typeof lightcraftToolContracts[K]['input']> };
