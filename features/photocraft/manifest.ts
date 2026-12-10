import type { ModuleDefinition } from '@sanaa/contracts';

/** Plain JSON: what PhotoCraft adds to Studio. Strings are keys in Studio's `en.json`. */
export const photocraftManifest = {
  id: 'photocraft',
  label: 'PhotoCraft',
  description: 'Adjust, crop, resize and export Library images. Every edit saves a new image and keeps the original.',
  version: '0.1.0',
  toolNamespace: 'photo',
  routes: [],
  slots: [{ slotId: 'canvas.inspector', id: 'photocraft.adjust', order: 40, viewKey: 'photocraft.adjust', label: 'Adjust' }],
  tools: [
    'photo.list_commands', 'photo.describe_command', 'photo.inspect', 'photo.job.get', 'photo.job.cancel',
    'photo.adjust', 'photo.crop', 'photo.resize', 'photo.export', 'photo.run_command',
  ],
} satisfies ModuleDefinition['manifest'];
