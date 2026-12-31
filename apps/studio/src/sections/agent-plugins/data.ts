import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { guidance, section } from '../../shared/extension-data.js';

const active = z.object({ pluginId: z.string(), enabled: z.boolean() });
const installed = active.extend({ digest: z.string() });
const row = active.extend({ description: z.string().nullable(), version: z.string().nullable(), archiveDigests: z.array(z.string()) });

export function agentPluginsData(api: StudioApi) {
  const { list, call } = section(api, 'agent_plugins', row);
  return { ...list, examples: [{ pluginId: 'studio-docs', name: 'Microsoft Learn' }],
    installExample: () => call('install_example', {}, installed),
    install: (archiveBase64: string, sha256: string) => call('install', { archiveBase64, sha256 }, installed),
    setEnabled: (pluginId: string, enabled: boolean) => call('set_enabled', { pluginId, enabled }, active),
    read: (pluginId: string, skill: string, file?: string) => call('read_skill', { pluginId, skill, file }, guidance),
    remove: ({ pluginId, archiveDigests }: z.output<typeof row>, approval?: string) =>
      call('remove', { pluginId, archiveDigests }, z.object({ pluginId: z.string(), removedDigests: z.array(z.string()) }), approval),
  };
}
