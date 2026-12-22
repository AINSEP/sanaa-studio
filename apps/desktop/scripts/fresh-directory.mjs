import { mkdir, rm } from 'node:fs/promises';

/** Staging only copies files in, so an earlier run's output has to go first or it ships with the next package. */
export async function freshDirectory(path) {
  await rm(path, { recursive: true, force: true });
  await mkdir(path, { recursive: true });
}
