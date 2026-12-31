import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { removed, section } from '../../shared/extension-data.js';

const activation = z.object({ pluginId: z.literal('word-count'), enabled: z.boolean() });
export function pluginsData(api: StudioApi) {
  const { list, call } = section(api, 'plugins', activation.extend({ version: z.string() }));
  const target = { pluginId: 'word-count' };
  return { ...list, examples: [{ ...target, name: 'Word Count' }],
    install: () => call('install', target, activation),
    setEnabled: (enabled: boolean) => call('set_enabled', { ...target, enabled }, activation),
    check: (text: string) => call('check', { ...target, text }, z.object({ count: z.number() })),
    remove: (approval?: string) => call('remove', target, removed, approval),
  };
}
