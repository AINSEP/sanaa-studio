import type { ModuleDefinition } from '@sanaa/contracts';

/** Plain JSON: what the fixture adds to Studio. Strings are keys in Studio's `en.json`. */
export const fixtureManifest = {
  id: 'fixture',
  label: 'Fixture module',
  description: 'A development module that proves pages, inspector panels and tools can be added and removed.',
  version: '0.1.0',
  toolNamespace: 'fixture',
  routes: [{
    path: '/modules/fixture/overview', kind: 'workspace', label: 'Fixture overview', viewKey: 'fixture.page',
    sidebar: { group: 'modules', order: 10, icon: 'flask-line' },
  }],
  slots: [{ slotId: 'canvas.inspector', id: 'fixture.selection', order: 50, viewKey: 'fixture.panel', label: 'Fixture selection' }],
  tools: ['fixture.inspect'],
} satisfies ModuleDefinition['manifest'];
