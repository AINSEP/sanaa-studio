import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaKindOf, provenance, Refusal, type ModulePublication, type ModuleServices, type StudioSettings } from '@sanaa/contracts';
import { privateMetadataCopy } from '../../adapters/craft/metadata.js';
import { inspectMedia } from '../../adapters/media/files.js';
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
  clock(): number;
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
    async read(assetId, kind) {
      live();
      const asset = await service.available(assetId);
      const actual = mediaKindOf(asset.mime);
      if (kind && kind !== actual) throw new Refusal('invalid_input', 'Choose a Library ' + kind + '.');
      const ref = await service.locate(asset);
      if (!await fileExists(ref)) {
        const message = kind === 'image' ? 'The Library image file is missing. Relink it to an available image.' : 'The Library asset file is missing.';
        throw new Refusal('not_found', message);
      }
      live();
      return { assetId, name: asset.name, path: ref.path, mime: asset.mime, kind: actual, probe: asset.probe };
    },
    async publishMany({ outputs, stripMetadata }) {
      live();
      const settings = await required.settings.read();
      const published = [];
      for (const output of outputs) {
        live();
        published.push(await sealOutput({ required, output, settings: { ...settings, stripMetadata: stripMetadata ?? settings.stripMetadata } }));
      }
      live();
      const resultAssetIds = await required.library.repos.insertDerived(published.map(output => output.asset));
      return { resultAssetIds, notices: published.flatMap(output => output.notice ? [output.notice] : []) };
    },
  };
}

async function sealOutput({ required, output, settings }: { required: Required; output: ModulePublication; settings: StudioSettings }) {
  const { mime } = await inspectMedia(output.path);
  const copy = await privateMetadataCopy({ path: output.path, directory: join(required.work, 'filing'), mime, settings });
  try {
    const sealed = await required.files.seal(copy.path);
    const asset = { id: output.id, name: output.name, ...sealed, provenance: provenance.parse(output.provenance),
      createdAt: required.clock(), trashedAt: null, folderId: null };
    return { asset, notice: copy.notice };
  } finally {
    await copy.dispose();
  }
}
