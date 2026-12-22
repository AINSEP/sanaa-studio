import { Refusal, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { photocraftEditor } from './editor.js';
import { photocraftEngineArtifact } from './engine-artifact.js';
import notices from './release-notices.json' with { type: 'json' };
import { photocraftManifest } from './manifest.js';
import type { PhotoEngine } from './src/ports.js';
import { trackInspections } from './src/inspections.js';
import { createPhotoRunner } from './src/runner.js';
import { photoTools } from './src/tools.js';

/** License texts from the upstream v0.24.5 tag. */
export const photocraftRelease: CraftRelease = { ...photocraftEngineArtifact, notices, versionOutput: 'build-suffix' };

export { photocraftEngineArtifact } from './engine-artifact.js';
export { photocraftEditor } from './editor.js';
export { photocraftManifest, photocraftPage } from './manifest.js';
export type { AnyEngineStep, EngineSource, EngineStep, PhotoEngine } from './src/ports.js';

/**
 * The PhotoCraft module. Server composition supplies the engine adapter; without one, or while its program is not
 * installed, Add refuses as unavailable and nothing is registered or recorded. The owner downloads the program from
 * the Modules tab, unless `customEngine` says they configured their own. The editor's web files download with it. Each activation gets its own job runner and
 * inspection tracker, both stopped and drained when the module is removed.
 */
export function photocraftModule(options: { engine?: PhotoEngine; clock?(): number; customEngine?: boolean } = {}): ModuleDefinition {
  return {
    manifest: photocraftManifest,
    engine: { artifact: photocraftRelease, files: photocraftEditor.files, custom: options.customEngine ?? false },
    editor: photocraftEditor,
    contribute({ signal, services }) {
      const { engine } = options;
      if (!engine) throw new Refusal('unavailable', 'PhotoCraft is not available on this computer yet.');
      const present = engine.presence();
      if (!present.ok) throw new Refusal('unavailable', present.message);
      const runner = createPhotoRunner({ engine, services, signal, clock: options.clock ?? Date.now });
      const inspections = trackInspections(engine, signal);
      const dispose = async () => { await Promise.all([runner.dispose(), inspections.dispose()]); };
      return { ...photoTools({ engine: inspections.engine, services, runner }), dispose };
    },
  };
}
