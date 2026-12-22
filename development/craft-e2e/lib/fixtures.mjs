import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const generator = fileURLToPath(new URL('../fixtures/generate.sh', import.meta.url));

export async function generateFixture(name, directory) {
  await exec('bash', [generator, name, directory], { timeout: 60_000, maxBuffer: 128 * 1024 });
  return join(directory, name);
}

export async function fileHash(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

/**
 * Uploads each fixture. In a case that `cannot` be done, a file Studio refuses at upload is passed on with the refusal,
 * as a user would see it.
 */
export async function stageFixtures(studio, { names, directory, uploads, mayRefuse }) {
  for (const name of names) {
    const path = await generateFixture(name, directory);
    try {
      const { uploadId } = await studio.stage(path);
      uploads.push({ name, uploadId, sha256: await fileHash(path) });
    } catch (error) {
      if (!mayRefuse || error.code !== 'invalid_input') throw error;
      uploads.push({ name, refused: error.message });
    }
  }
}

/** Studio's chat page has no attach control, so a staged upload is named in the message for `asset.import`. */
export function userMessage(message, uploads) {
  const section = (title, rows) => rows.length ? '\n\n' + title + '\n' + rows.join('\n') : '';
  return message
    + section('Studio attachments (staged for import):',
      uploads.filter(upload => upload.uploadId).map(({ name, uploadId }) => '- ' + name + ' (uploadId ' + uploadId + ')'))
    + section('Studio refused these uploads:',
      uploads.filter(upload => upload.refused).map(({ name, refused }) => '- ' + name + ': ' + refused));
}
