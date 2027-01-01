import { join } from 'node:path';
import type { DocumentAccess } from '@sanaa/craft/document-tools';
import type { LiveEditors, ModuleDefinition } from '@sanaa/contracts';
import { designcraftModule, designcraftRelease } from '@sanaa/designcraft';
import { figcraftModule, figcraftRelease } from '@sanaa/figcraft';
import { photocraftModule, photocraftRelease } from '@sanaa/photocraft';
import { effectcraftModule, effectcraftRelease } from '@sanaa/effectcraft';
import { deckcraftModule, deckcraftRelease } from '@sanaa/deckcraft';
import { filmcraftModule, filmcraftRelease } from '@sanaa/filmcraft';
import { anicraftModule, anicraftRelease } from '@sanaa/anicraft';
import type { EngineLauncher } from '../adapters/craft/engine.js';
import { documentFiles } from '../adapters/craft/files.js';
import { createDesigncraftEngine } from '../adapters/designcraft/engine.js';
import { createFigcraftEngine } from '../adapters/figcraft/engine.js';
import { pdfFiles, type PdfFiles } from '../adapters/pdfcraft/files.js';
import { createPhotocraftEngine } from '../adapters/photocraft/engine.js';
import { createEffectcraftEngine } from '../adapters/effectcraft/engine.js';
import { createDeckcraftEngine } from '../adapters/deckcraft/engine.js';
import { lightcraftModule, lightcraftRelease } from '@sanaa/lightcraft';
import { pdfcraftModule, pdfcraftRelease } from '@sanaa/pdfcraft';
import { createLightcraftEngine } from '../adapters/lightcraft/engine.js';
import { createPdfcraftEngine } from '../adapters/pdfcraft/engine.js';
import { soundcraftModule, soundcraftRelease } from '@sanaa/soundcraft';
import { texturecraftModule, texturecraftRelease } from '@sanaa/texturecraft';
import { extractAudio } from '../adapters/media/extract-audio.js';
import { createSoundcraftEngine } from '../adapters/soundcraft/engine.js';
import { createTexturecraftEngine } from '../adapters/texturecraft/engine.js';
import { vectorcraftModule, vectorcraftRelease } from '@sanaa/vectorcraft';
import { materialcraftModule, materialcraftRelease } from '@sanaa/materialcraft';
import { createVectorcraftEngine } from '../adapters/vectorcraft/engine.js';
import { createMaterialcraftEngine } from '../adapters/materialcraft/engine.js';
import { createFilmcraftEngine } from '../adapters/filmcraft/engine.js';
import { createAnicraftEngine } from '../adapters/anicraft/engine.js';
import { installedFfmpeg } from '../adapters/media/studio-ffmpeg.js';

/** The data directory, host platform and optional executable overrides by engine ID. */
export type EngineLocations = { root: string; windows: boolean; paths?: Readonly<Record<string, string | undefined>>; mediaPath?: string; editors?: LiveEditors };

/**
 * The production module catalog. Modules are first-party code composed here: nothing is discovered, evaluated or
 * loaded from a URL or file. PhotoCraft gets the native adapter for the separately installed `photocraft-cli`; while
 * that program is missing, adding the module reports that it is unavailable and registers nothing. The owner downloads
 * the program from the Modules tab, which is not offered when `SANAA_PHOTOCRAFT_PATH` names their own.
 */
export function productionModules(locations: EngineLocations, pdf = productionPdfEngine(locations)): readonly ModuleDefinition[] {
  return [
    productionPhotoModule(locations),
    productionLightModule(locations),
    pdfcraftModule({ engine: pdf, access: documentAccess(locations.editors), customEngine: locations.paths?.pdfcraft !== undefined }),
    productionSoundModule(locations),
    productionTextureModule(locations),
    productionEffectModule(locations),
    productionDeckModule(locations),
    productionVectorModule(locations),
    productionMaterialModule(locations),
    productionFilmModule(locations),
    productionAnimationModule(locations),
    productionFigcraftModule(locations),
    productionDesigncraftModule(locations),
  ];
}

/** What a module's tools need to work on the document open in its editor page. */
const documentAccess = (editors: LiveEditors | undefined): DocumentAccess | undefined => editors && { editors, files: documentFiles };

function productionSoundModule({ root, windows, paths, editors, mediaPath = '' }: EngineLocations): ModuleDefinition {
  const override = paths?.soundcraft;
  const extract = extractAudio({ root, windows, path: mediaPath });
  const engine = createSoundcraftEngine({ root, platform: windows ? 'win32' : process.platform, release: soundcraftRelease, override, extract });
  return soundcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

function productionTextureModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.texturecraft;
  const engine = createTexturecraftEngine({ root, platform: windows ? 'win32' : process.platform, release: texturecraftRelease, override });
  return texturecraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

function productionPhotoModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.photocraft;
  const engine = createPhotocraftEngine({ root, platform: windows ? 'win32' : process.platform, release: photocraftRelease, override, work: join(root, 'work') });
  return photocraftModule({ engine, editors, customEngine: override !== undefined });
}

function productionLightModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.lightcraft;
  const engine = createLightcraftEngine({ root, platform: windows ? 'win32' : process.platform, override }, lightcraftRelease);
  return lightcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

export function productionPdfEngine({ root, windows, paths }: EngineLocations) {
  return createPdfcraftEngine({ root, platform: windows ? 'win32' : process.platform, override: paths?.pdfcraft }, pdfcraftRelease);
}

function productionVectorModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.vectorcraft;
  const engine = createVectorcraftEngine({ root, platform: windows ? 'win32' : process.platform, release: vectorcraftRelease, override });
  return vectorcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

function productionMaterialModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.materialcraft;
  const engine = createMaterialcraftEngine({ root, platform: windows ? 'win32' : process.platform, release: materialcraftRelease, override });
  return materialcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

function productionFigcraftModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.figcraft;
  const engine = createFigcraftEngine({ root, platform: windows ? 'win32' : process.platform, override }, figcraftRelease);
  return figcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

function productionDesigncraftModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.designcraft;
  const engine = createDesigncraftEngine({ root, platform: windows ? 'win32' : process.platform, override }, designcraftRelease);
  return designcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

export function productionPdfFiles({ root }: Pick<EngineLocations, 'root' | 'windows'>, launch: EngineLauncher): PdfFiles {
  return pdfFiles({ root, launch });
}

const development: Record<string, () => Promise<ModuleDefinition>> = {
  fixture: async () => (await import('@sanaa/fixture')).fixtureModule,
};

/**
 * The catalog for this server: production modules plus any development modules named in a comma-separated list.
 * Development modules load only when named, through a literal dynamic import, so a server that does not ask for one
 * never loads its code.
 */
export async function moduleCatalog(named: string | undefined, locations: EngineLocations, pdf?: ReturnType<typeof productionPdfEngine>): Promise<readonly ModuleDefinition[]> {
  const ids = (named ?? '').split(',').map(id => id.trim()).filter(Boolean);
  return [...productionModules(locations, pdf), ...await Promise.all(ids.map(loadDevelopment))];
}

function loadDevelopment(id: string): Promise<ModuleDefinition> {
  const load = Object.hasOwn(development, id) ? development[id] : undefined;
  if (!load) throw new Error('Unknown development module: ' + id);
  return load();
}

function productionEffectModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.effectcraft;
  const engine = createEffectcraftEngine({ root, platform: windows ? 'win32' : process.platform, release: effectcraftRelease, override });
  return effectcraftModule(engine, override !== undefined, documentAccess(editors));
}

function productionDeckModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.deckcraft;
  const engine = createDeckcraftEngine({ root, platform: windows ? 'win32' : process.platform, release: deckcraftRelease, override });
  return deckcraftModule(engine, override !== undefined, documentAccess(editors));
}

function productionFilmModule({ root, windows, paths, editors }: EngineLocations): ModuleDefinition {
  const override = paths?.filmcraft;
  const engine = createFilmcraftEngine({ root, platform: windows ? 'win32' : process.platform, release: filmcraftRelease, override });
  return filmcraftModule({ engine, customEngine: override !== undefined, access: documentAccess(editors) });
}

function productionAnimationModule({ root, windows, paths, mediaPath = '' }: EngineLocations): ModuleDefinition {
  const override = paths?.anicraft;
  const engine = createAnicraftEngine({ root, platform: windows ? 'win32' : process.platform, release: anicraftRelease, override,
    ffmpeg: installedFfmpeg({ root, windows, path: mediaPath }) });
  return anicraftModule({ engine, customEngine: override !== undefined });
}
