import { createElement, Fragment, type ComponentType } from 'react';
import { psdMime, type EditorDocumentPort, type ModulePageProps } from '@sanaa/contracts';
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
    'lightcraft.page': titled('Develop photos', lazyView('lightcraft.page', () => import('@sanaa/lightcraft/ui').then(ui => ({ default: ui.LightcraftPage })))),
    'pdfcraft.page': titled('PDF tools', lazyView('PdfcraftPage', () => import('@sanaa/pdfcraft/ui').then(ui => ({ default: ui.PdfcraftPage })))),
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
  /** The module's tools behind Open from Library and Save to Library. */
  openTool: string; saveTool: string;
  /** The Library file types the editor opens. */
  accepts: readonly string[];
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
};
