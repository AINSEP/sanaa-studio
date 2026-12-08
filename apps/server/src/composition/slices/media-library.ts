import { bindLibrary, createLibraryRepos } from '@sanaa/media-library';
import type { SqlPort } from '@sanaa/contracts';
import type { createMediaFiles } from '../../adapters/media/files.js';

export function mountLibrary(required: { sql: SqlPort; files: Awaited<ReturnType<typeof createMediaFiles>>; clock: () => number }): ReturnType<typeof bindLibrary> & { repos: ReturnType<typeof createLibraryRepos> } {
  const repos = createLibraryRepos(required.sql);
  return { ...bindLibrary({ ...repos, files: required.files, clock: required.clock }), repos };
}
