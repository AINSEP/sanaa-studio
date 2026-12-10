import { Refusal, type ModuleDefinition } from '@sanaa/contracts';
import { photocraftManifest } from './manifest.js';
import type { PhotoEngine } from './src/ports.js';
import { createPhotoRunner } from './src/runner.js';
import { photoTools } from './src/tools.js';

export { photocraftManifest } from './manifest.js';
export type { EngineSource, EngineStep, PhotoEngine } from './src/ports.js';

/**
 * The PhotoCraft module. Server composition supplies the engine adapter; without one, or while its program is not
 * installed, Add refuses as unavailable and nothing is registered or recorded. Each activation gets its own job runner, stopped when the module is removed.
 */
export function photocraftModule(options: { engine?: PhotoEngine; clock?(): number } = {}): ModuleDefinition {
  return {
    manifest: photocraftManifest,
    contribute({ signal, services }) {
      const { engine } = options;
      if (!engine) throw new Refusal('unavailable', 'PhotoCraft is not available on this computer yet.');
      const present = engine.presence();
      if (!present.ok) throw new Refusal('unavailable', present.message);
      const runner = createPhotoRunner({ engine, services, signal, clock: options.clock ?? Date.now });
      return { ...photoTools({ engine, services, runner }), dispose: runner.dispose };
    },
  };
}
