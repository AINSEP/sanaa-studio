import { bindLibrary, createLibraryRepos } from '@sanaa/media-library';
import type { SqlPort } from '@sanaa/contracts';
import { createAudioFiles } from '../../adapters/media/audio.js';
import { createPrivateMetadata } from '../../adapters/craft/metadata.js';
import { cleanSvg } from '../../adapters/filing/svg.js';
import { createMediaFiles } from '../../adapters/media/files.js';
import { productionPdfFiles } from '../modules.js';

export function mountLibrary(required: { sql: SqlPort; files: Awaited<ReturnType<typeof createMediaFiles>>; clock: () => number }): ReturnType<typeof bindLibrary> & { repos: ReturnType<typeof createLibraryRepos> } {
  const repos = createLibraryRepos(required.sql);
  return { ...bindLibrary({ ...repos, files: required.files, clock: required.clock }), repos };
}

export async function libraryMedia({ root, windows, installer }: { root: string; windows: boolean; installer: Parameters<typeof createAudioFiles>[0] }) {
  const audio = createAudioFiles(installer);
  const pdf = productionPdfFiles({ root, windows });
  const files = await createMediaFiles(root, { probeAudio: audio.probe, probePdf: pdf.probe });
  const filing = createPrivateMetadata({ audio: audio.clean, svg: cleanSvg, pdf: pdf.clean });
  return { files, filing };
}
