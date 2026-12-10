import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal, type ModuleServices } from '@sanaa/contracts';
import { locationSafeCopy } from '../../adapters/images/filing.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import type { SettingsStore } from '../../adapters/sql/settings.js';
import type { createErrors } from '../../errors.js';
import type { mountLibrary } from '../slices/media-library.js';
import { fileExists } from './canvas-library.js';

type Required = {
  /** Studio's work directory, emptied at every start, so staging left by a crash never outlives the next launch. */
  work: string;
  library: ReturnType<typeof mountLibrary>;
  files: Awaited<ReturnType<typeof createMediaFiles>>;
  errors: ReturnType<typeof createErrors>;
  /** Read at every publish, with no cache, so a change to the owner's privacy setting applies to the next filed image. */
  settings: Pick<SettingsStore, 'read'>;
};

/**
 * The services each module activation receives. Library reads resolve paths from stored assets only; staging lives in a
 * private per-module directory; publishing removes location data unless the owner chose to keep it (see
 * `locationSafeCopy`), seals the file and inserts a derived asset with the module's provenance. Every
 * call refuses once the activation's signal aborts. Publishing stays outside the dispatcher's write lane, like video jobs,
 * because uninstall holds the lane while it waits for module jobs to stop.
 */
export function moduleServices(required: Required) {
  return (moduleId: string, signal: AbortSignal): ModuleServices => {
    const live = () => { if (signal.aborted) throw new Refusal('unavailable', 'This module was removed. Add it again from Modules.'); };
    return {
      library: libraryServices(required, live),
      async staging() {
        live();
        const base = join(required.work, 'modules', moduleId);
        await mkdir(base, { recursive: true, mode: 0o700 });
        const directory = await mkdtemp(join(base, 'job-'));
        return { directory, dispose: () => rm(directory, { recursive: true, force: true }) };
      },
      report: (error, step) => required.errors.reporter.record({ error, step, operation: 'modules.' + moduleId }).errorId,
    };
  };
}

function libraryServices(required: Required, live: () => void): ModuleServices['library'] {
  const { service } = required.library;
  return {
    async image(assetId) {
      live();
      const asset = await service.available(assetId);
      if (!asset.mime.startsWith('image/')) throw new Refusal('invalid_input', 'Choose a Library image.');
      const ref = await service.locate(asset);
      if (!await fileExists(ref)) throw new Refusal('not_found', 'The Library image file is missing. Relink it to an available image.');
      const { width, height } = asset.probe;
      if (!width || !height) throw new Refusal('invalid_input', 'This image has no recorded size. Import it again.');
      return { assetId, name: asset.name, path: ref.path, mime: asset.mime, width, height };
    },
    async publish(input) {
      live();
      const { keepLocation } = await required.settings.read();
      const copy = await locationSafeCopy({ path: input.path, directory: join(required.work, 'filing'), keepLocation });
      try {
        const sealed = await required.files.seal(copy.path);
        live();
        const asset = await service.derived({ id: input.id, name: input.name, ...sealed, provenance: input.provenance });
        return { id: asset.id };
      } finally {
        await copy.dispose();
      }
    },
  };
}
