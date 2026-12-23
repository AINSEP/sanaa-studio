import { bindLibrary } from '@sanaa/media-library';
import { createLibraryRepos } from '@sanaa/media-library/sql';
import type { SqlPort } from '@sanaa/contracts';
import type { EngineLauncher } from '../../adapters/craft/engine.js';
import { createAudioCleaner } from '../../adapters/media/audio.js';
import { createPrivateMetadata } from '../../adapters/craft/metadata.js';
import { cleanPptx } from '../../adapters/media/pptx-metadata.js';
import { cleanPsd } from '../../adapters/media/psd-metadata.js';
import { createVideoCleaner } from '../../adapters/media/video-metadata.js';
import { cleanSvg } from '../../adapters/filing/svg.js';
import { createLibraryImages } from '../../adapters/media/look.js';
import { createMediaFiles } from '../../adapters/media/files.js';
import { createMediaProbe } from '../../adapters/media/probe.js';
import { productionPdfFiles } from '../modules.js';

export function mountLibrary(required: { sql: SqlPort; files: Awaited<ReturnType<typeof createMediaFiles>>; clock: () => number }): ReturnType<typeof bindLibrary> & { repos: ReturnType<typeof createLibraryRepos> } {
  const repos = createLibraryRepos(required.sql);
  return { ...bindLibrary({ ...repos, files: required.files, images: createLibraryImages(), clock: required.clock }), repos };
}

export async function libraryMedia({ root, windows, installer, pdfLaunch }: { root: string; windows: boolean; installer: Parameters<typeof createMediaProbe>[0]; pdfLaunch: EngineLauncher }) {
  const pdf = productionPdfFiles({ root, windows }, pdfLaunch);
  const files = await createMediaFiles(root, { probeMedia: createMediaProbe(installer), probePdf: pdf.probe });
  const filing = createPrivateMetadata({ audio: createAudioCleaner(installer), video: createVideoCleaner(installer), svg: cleanSvg,
    pdf: pdf.clean, psd: cleanPsd, pptx: cleanPptx });
  return { files, filing };
}
