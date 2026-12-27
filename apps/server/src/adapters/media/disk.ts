import { statfs } from 'node:fs/promises';
import { Refusal } from '@sanaa/contracts';

/** Left free for the database, previews and everything else on the volume. */
export const diskReserveBytes = 64 * 1024 ** 2;

export const diskFull = () => new Refusal('unavailable', 'There is not enough free disk space for this file. Free some space and try again.');

/** Refuses when `directory`'s volume cannot take `bytes` more. Large files are limited by the disk, so it is measured. */
export async function ensureSpace(directory: string, bytes = 0) {
  const { bavail, bsize } = await statfs(directory);
  if (bavail * bsize < bytes + diskReserveBytes) throw diskFull();
}
