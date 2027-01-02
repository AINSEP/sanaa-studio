import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaKindOf, modulePublication, Refusal, type ModulePublication, type ModuleServices, type StudioSettings } from '@sanaa/contracts';
import type { createPrivateMetadata } from '../../adapters/craft/metadata.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import type { SettingsStore } from '../../adapters/sql/settings.js';
import type { createErrors } from '../../errors.js';
import type { mountLibrary } from '../slices/media-library.js';
import type { bindJobRuns } from '../../adapters/jini/job-records.js';
import { fileExists } from './linked-media.js';

type Required = {
  /** Studio's work directory, emptied at every start, so staging left by a crash never outlives the next launch. */
  work: string;
  library: ReturnType<typeof mountLibrary>;
  files: Awaited<ReturnType<typeof createMediaFiles>>;
  errors: ReturnType<typeof createErrors>;
  /** Read at every publish so a settings change applies to the next batch. */
  settings: Pick<SettingsStore, 'read'>;
  clock(): number;
  jobRuns?: ReturnType<typeof bindJobRuns>;
  filing: ReturnType<typeof createPrivateMetadata>;
};

/**
 * The services each module activation receives. Library reads resolve paths from stored assets only; staging lives in a
 * private per-module directory; publishing applies the owner's privacy settings before sealing the files and inserting
 * the derived assets with the module's provenance. Every
 * call refuses once the activation's signal aborts. Publishing stays outside the dispatcher's write lane, like video jobs,
 * because uninstall holds the lane while it waits for module jobs to stop.
 */
export function moduleServices(required: Required) {
  return (moduleId: string, signal: AbortSignal): ModuleServices => {
    const live = () => { if (signal.aborted) throw new Refusal('unavailable', 'This module was removed. Add it again from Modules.'); };
    return {
      library: libraryServices(required, live),
      recordJob: required.jobRuns?.('craft', moduleId),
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
      return { assetId, name: asset.name, path: ref.path, mime: asset.mime, kind: actual, probe: asset.probe, provenance: asset.provenance, importReceipt: asset.importReceipt };
    },
    async publishMany({ outputs, stripMetadata }) {
      live();
      const batch = validateBatch(outputs);
      const saved = await required.settings.read();
      const settings = { ...saved, stripMetadata: stripMetadata ?? saved.stripMetadata };
      const published = [];
      const taken = new Set<string>();
      for (const output of batch) {
        live();
        const name = output.distinct ? await required.library.repos.freeName(output.name, taken) : output.name;
        taken.add(name);
        published.push(await sealOutput({ required, output: { ...output, name }, settings }));
      }
      live();
      const resultAssetIds = await required.library.repos.insertDerived(published.map(output => output.asset));
      return { resultAssetIds, notices: published.flatMap(output => output.notice ? [output.notice] : []) };
    },
  };
}

function validateBatch(outputs: readonly ModulePublication[]) {
  if (outputs.length > 640) throw new Refusal('invalid_input', 'Save at most 640 results in one job.');
  const checked = modulePublication.array().safeParse(outputs);
  if (!checked.success) throw new Refusal('invalid_input', 'Each result needs a valid asset ID, name, staged file path and provenance.');
  if (new Set(checked.data.map(output => output.id)).size !== checked.data.length) {
    throw new Refusal('conflict', 'A job output ID was used more than once.');
  }
  return checked.data;
}

async function sealOutput({ required, output, settings }: { required: Required; output: ModulePublication; settings: StudioSettings }) {
  const copy = await required.filing({ path: output.path, name: output.name, directory: join(required.work, 'filing'), ...settings });
  try {
    const sealed = await required.files.seal(copy.path, undefined, output.name);
    const asset = { id: output.id, name: output.name, ...sealed, provenance: output.provenance,
      createdAt: required.clock(), trashedAt: null, folderId: null };
    return { asset, notice: copy.notice };
  } finally {
    await copy.dispose().catch(error => {
      required.errors.reporter.record({ error, step: 'Remove metadata staging', operation: 'modules.publish' });
    });
  }
}
