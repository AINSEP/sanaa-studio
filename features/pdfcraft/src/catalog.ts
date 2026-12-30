import { createCatalogs } from '@sanaa/craft/catalog';
import catalog from '../catalog/0.23.2.json' with { type: 'json' };
import unavailable from '../catalog/0.23.2.unavailable.json' with { type: 'json' };
import { pdfHygiene } from '../contracts.js';

const commands: readonly { id: string; label: string; params: { properties?: object } | null }[] = catalog.commands;

export const pdfCatalogs = createCatalogs('pdfcraft-cli', [{
  ...catalog,
  commands: commands.map(({ id, label, params }) => ({
    id, label, params: params ? JSON.stringify(params, null, 2) : 'This command has no headless tool in this release.',
  })),
}], { unavailable: [unavailable], revertTool: pdfHygiene.revertTool });

export const documentCommands = new Set(commands
  .filter(({ params }) => Object.hasOwn(params?.properties ?? {}, 'doc'))
  .map(({ id }) => id));
