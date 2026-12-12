import { isAbsolute } from 'node:path';
import { arg, generateCatalog } from './craft-catalog.mjs';

const program = arg('--program') ?? process.env.SANAA_PHOTOCRAFT_PATH;
if (!program || !isAbsolute(program)) {
  console.error('Pass --program <absolute path to photocraft-cli> or set SANAA_PHOTOCRAFT_PATH.');
  process.exitCode = 2;
} else {
  await generateCatalog({ engine: 'photocraft', program });
}
