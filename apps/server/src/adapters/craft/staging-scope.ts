import { realpath } from 'node:fs/promises';
import { posix } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import type { SandboxScope } from './sandbox.js';

type StagingScope = SandboxScope & { work?: string };
type PathKey = (path: string) => string;

const outsideWork = 'The sandbox staging folder is outside Sanaa’s work directory.';
const outsideStaging = 'The sandbox scope includes a path outside the job’s staging folder.';
const { isAbsolute, relative, sep } = posix;
const caseSensitive: PathKey = path => path;

function inside(root: string, path: string, key: PathKey): boolean {
  if (!isAbsolute(root) || !isAbsolute(path)) return false;
  const offset = relative(key(root), key(path));
  return !isAbsolute(offset) && offset !== '..' && !offset.startsWith('..' + sep);
}

export function checkStagingScope({ staging, work, readable, writable }: StagingScope, key = caseSensitive): void {
  if (staging && (!work || !inside(work, staging, key) || relative(key(work), key(staging)) === '')) {
    throw new Refusal('unavailable', outsideWork);
  }
  if ([...readable, ...writable].some(path => !staging || !inside(staging, path, key))) {
    throw new Refusal('unavailable', outsideStaging);
  }
}

async function canonical(path: string): Promise<string> {
  if (!isAbsolute(path)) throw new Refusal('unavailable', 'The sandbox scope requires absolute paths.');
  try { return await realpath(path); }
  catch { throw new Refusal('unavailable', 'The sandbox could not resolve a staging scope path.'); }
}

/** Check the actual mount targets so a symlink cannot grant access outside the job. */
export async function resolveStagingScope(scope: StagingScope, key = caseSensitive): Promise<StagingScope> {
  if (!scope.staging) {
    checkStagingScope(scope, key);
    return scope;
  }
  if (!scope.work) throw new Refusal('unavailable', outsideWork);
  const [work, staging, readable, writable] = await Promise.all([
    canonical(scope.work), canonical(scope.staging),
    Promise.all(scope.readable.map(canonical)), Promise.all(scope.writable.map(canonical)),
  ]);
  const resolved = { work, staging, readable, writable };
  checkStagingScope(resolved, key);
  return resolved;
}
