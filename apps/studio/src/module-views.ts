import { createElement, Fragment, type ComponentType } from 'react';
import { pptxMime, psdMime, type EditorDocumentPort, type EditorStartupTheme, type ModulePageProps } from '@sanaa/contracts';
import { editEditorJson } from './editor-frame/settings-format.js';
import { PageHeader } from './shared/page-chrome.js';
import { lazyView } from './shared/lazy-view.js';
import type { PageViews, PanelViews } from './shell/slots.js';

/**
 * App-owned module views keyed by manifest `viewKey`. Every entry is a literal lazy import, so a module's code loads
 * only when an installed module's page or panel renders; a module never supplies a URL. The fixture module is a
 * development aid: production builds drop that branch, and with it the fixture chunk.
 */
/** A module package cannot reach the shell's heading row, so its page is titled here. */
function titled(title: string, View: ComponentType<ModulePageProps>) {
  return (props: ModulePageProps) => createElement(Fragment, null, createElement(PageHeader, { title }), createElement(View, props));
}

const production: { panels: PanelViews; pages: PageViews } = {
  panels: {
    'photocraft.adjust': lazyView('photocraft.adjust', () => import('@sanaa/photocraft/ui').then(ui => ({ default: ui.AdjustPanel }))),
  },
  pages: {
    'lightcraft.page': titled('Develop photos', lazyView('lightcraft.page', () => import('./pages/LightcraftPage.js').then(page => ({ default: page.LightcraftPage })))),
    'pdfcraft.page': titled('PDF tools', lazyView('PdfcraftPage', () => import('./pages/PdfcraftPage.js').then(page => ({ default: page.PdfcraftPage })))),
    'soundcraft.edit': lazyView('soundcraft.edit', () => import('./pages/SoundCraftPage.js')),
    'texturecraft.edit': lazyView('texturecraft.edit', () => import('./pages/TextureCraftPage.js')),
    'effectcraft.page': lazyView('effectcraft.page', () => import('./pages/EffectCraftPage.js').then(page => ({ default: page.EffectCraftPage }))),
    'deckcraft.page': lazyView('deckcraft.page', () => import('./pages/DeckCraftPage.js').then(page => ({ default: page.DeckCraftPage }))),
    'vectorcraft.page': lazyView('vectorcraft.page', () => import('./pages/VectorCraftPage.js').then(ui => ({ default: ui.VectorCraftPage }))),
    'materialcraft.page': lazyView('materialcraft.page', () => import('./pages/MaterialCraftPage.js').then(ui => ({ default: ui.MaterialCraftPage }))),
    'filmcraft.overview': lazyView('filmcraft.overview', () => import('./pages/CraftPage.js').then(ui => ({ default: ui.FilmCraftPage }))),
    'anicraft.overview': lazyView('anicraft.overview', () => import('./pages/CraftPage.js').then(ui => ({ default: ui.AniCraftPage }))),
    'figcraft.documents': lazyView('figcraft.documents', () => import('./pages/craft-documents/CraftDocumentsPage.js').then(ui => ({ default: ui.FigcraftDocumentsPage }))),
    'designcraft.documents': lazyView('designcraft.documents', () => import('./pages/craft-documents/CraftDocumentsPage.js').then(ui => ({ default: ui.DesigncraftDocumentsPage }))),
  },
};

const development: { panels: PanelViews; pages: PageViews } = import.meta.env.DEV ? {
  panels: { 'fixture.panel': lazyView('fixture.panel', () => import('@sanaa/fixture/ui').then(ui => ({ default: ui.FixturePanel }))) },
  pages: { 'fixture.page': titled('Fixture overview', lazyView('fixture.page', () => import('@sanaa/fixture/ui').then(ui => ({ default: ui.FixturePage })))) },
} : { panels: {}, pages: {} };

export const moduleViews: { panels: PanelViews; pages: PageViews } = {
  panels: { ...production.panels, ...development.panels },
  pages: { ...production.pages, ...development.pages },
};

/** An editor page whose open document Studio can work on. */
export type EditorDocuments = {
  driver(): Promise<(frame: HTMLIFrameElement) => EditorDocumentPort>;
  startupTheme?(): Promise<EditorStartupTheme>;
  /** The module's tools behind Open from Library and Save to Library. */
  openTool: string; saveTool: string;
  /** For an editor whose own New gives a document Studio cannot save: the module's job tool that files a new one instead. */
  create?: { label: string; tool: string; jobTool: string; input: Readonly<Record<string, unknown>> };
  /** The Library file types the editor opens. */
  accepts: readonly string[];
  /** The module whose Craft projects it opens too. */
  projects?: string;
};
/** By module; each module's driver loads with its editor. */
export const editorDocuments: Readonly<Record<string, EditorDocuments>> = {
  photocraft: {
    driver: () => import('@sanaa/photocraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'photo.document.open', saveTool: 'photo.document.save',
    accepts: ['image/png', 'image/jpeg', 'image/webp', psdMime],
  },
  pdfcraft: {
    driver: () => import('@sanaa/pdfcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'pdf.document.open', saveTool: 'pdf.document.save', accepts: ['application/pdf'],
  },
  designcraft: {
    startupTheme: () => import('@sanaa/designcraft/ui').then(ui => ui.createStartupTheme(editEditorJson)),
    driver: () => import('@sanaa/designcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'design.document.open', saveTool: 'design.document.save',
    accepts: ['application/vnd.adobe.indesign-idml-package'], projects: 'designcraft',
  },
  materialcraft: {
    startupTheme: () => Promise.all([import('@sanaa/materialcraft/ui'), import('smol-toml')])
      .then(([ui, toml]) => ui.createStartupTheme(toml.parse)),
    driver: () => import('@sanaa/materialcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'material.document.open', saveTool: 'material.document.save', accepts: [], projects: 'materialcraft',
    create: { label: 'New material', tool: 'material.generate', jobTool: 'material.job.get', input: { template: 'pbr' } },
  },
  texturecraft: {
    startupTheme: () => import('@sanaa/texturecraft/ui').then(ui => ui.createStartupTheme(editEditorJson)),
    driver: () => import('@sanaa/texturecraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'texture.document.open', saveTool: 'texture.document.save', accepts: [], projects: 'texturecraft',
  },
  deckcraft: {
    driver: () => import('@sanaa/deckcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'deck.document.open', saveTool: 'deck.document.save', projects: 'deckcraft',
    accepts: [pptxMime, 'image/png', 'image/jpeg'],
  },
  filmcraft: {
    driver: () => import('@sanaa/filmcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'film.document.open', saveTool: 'film.document.save', projects: 'filmcraft',
    accepts: ['video/mp4', 'video/quicktime', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/flac', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/aiff', 'image/png', 'image/jpeg', 'image/webp'],
  },
  effectcraft: {
    driver: () => import('@sanaa/effectcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'effect.document.open', saveTool: 'effect.document.save', projects: 'effectcraft',
    accepts: ['video/mp4', 'video/quicktime', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/flac', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/aiff', 'image/png', 'image/jpeg', 'image/webp'],
  },
  soundcraft: {
    driver: () => import('@sanaa/soundcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'sound.document.open', saveTool: 'sound.document.save', projects: 'soundcraft',
    accepts: ['audio/mpeg', 'audio/wav', 'audio/flac', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/aiff', 'video/mp4', 'video/quicktime', 'video/webm'],
  },
  lightcraft: {
    driver: () => import('@sanaa/lightcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'light.document.open', saveTool: 'light.document.save',
    accepts: ['image/png', 'image/jpeg', 'image/webp', 'image/avif'],
  },
  figcraft: {
    driver: () => import('@sanaa/figcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'fig.document.open', saveTool: 'fig.document.save',
    accepts: ['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp', 'application/x-figma', 'application/x-penpot', 'application/json'],
    projects: 'figcraft',
  },
  vectorcraft: {
    driver: () => import('@sanaa/vectorcraft/ui').then(ui => ui.createEditorDocument),
    openTool: 'vector.document.open', saveTool: 'vector.document.save',
    accepts: ['image/svg+xml', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp'], projects: 'vectorcraft',
  },
};
