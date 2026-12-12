import { readFileSync } from 'node:fs';
import { z } from 'zod';

const catalogShape = z.strictObject({
  engine: z.literal('texturecraft-cli'),
  version: z.string(),
  commands: z.array(z.strictObject({ id: z.string(), label: z.string(), params: z.string() })),
});

/** Load and validate the release catalog for tests without launching TextureCraft. */
export function readCatalog() {
  const file = new URL('../catalog/0.7.3.json', import.meta.url);
  return catalogShape.parse(JSON.parse(readFileSync(file, 'utf8')));
}
