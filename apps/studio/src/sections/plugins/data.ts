import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { checked, removed, section } from '../../shared/extension-data.js';

const activation = z.object({ pluginId: z.literal('word-count'), enabled: z.boolean() });
export function pluginsData(api: StudioApi) {
  const list = section(() => api.invoke('plugins.list', {}), activation.extend({ version: z.string() }));
  const target = { pluginId: 'word-count' };
  return { ...list, examples: [{ ...target, name: 'Word Count' }],
    install: () => checked(api.invoke('plugins.install', target), activation),
    setEnabled: (enabled: boolean) => checked(api.invoke('plugins.set_enabled', { ...target, enabled }), activation),
    check: (text: string) => checked(api.invoke('plugins.check', { ...target, text }), z.object({ count: z.number() })),
    remove: (approval?: string) => checked(api.invoke('plugins.remove', target, approval), removed),
  };
}
