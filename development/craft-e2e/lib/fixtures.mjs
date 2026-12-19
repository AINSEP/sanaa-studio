import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { out } from './files.mjs';

const exec = promisify(execFile);
const generator = fileURLToPath(new URL('../fixtures/generate.sh', import.meta.url));

export async function stageFixtures(studio, names, uploads) {
  for (const name of names) {
    await exec('bash', [generator, name], { timeout: 60_000, maxBuffer: 128 * 1024 });
    const { uploadId } = await studio.stage(join(out, 'fixtures', name));
    uploads.push({ name, uploadId });
  }
}

export function userMessage(message, uploads) {
  if (!uploads.length) return message;
  return message + '\n\nStudio attachments (staged for import):\n'
    + uploads.map(({ name, uploadId }) => '- ' + name + ' (uploadId ' + uploadId + ')').join('\n');
}
