import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { checked, guidance, section } from '../../shared/extension-data.js';

const active = z.object({ pluginId: z.string(), enabled: z.boolean() });
const installed = active.extend({ digest: z.string() });
const row = active.extend({ description: z.string().nullable(), version: z.string().nullable(), archiveDigests: z.array(z.string()),
  skills: z.array(z.string()) });

export function agentPluginsData(api: StudioApi) {
  const list = section(() => api.invoke('agent_plugins.list', {}), row);
  return { ...list, examples: [{ pluginId: 'studio-docs', name: 'Microsoft Learn' }],
    installExample: () => checked(api.invoke('agent_plugins.install_example', {}), installed),
    install: (archiveBase64: string, sha256: string) => checked(api.invoke('agent_plugins.install', { archiveBase64, sha256 }), installed),
    setEnabled: (pluginId: string, enabled: boolean) => checked(api.invoke('agent_plugins.set_enabled', { pluginId, enabled }), active),
    read: (pluginId: string, skill: string, file?: string) => checked(api.invoke('agent_plugins.read_skill', { pluginId, skill, file }), guidance),
    remove: ({ pluginId, archiveDigests }: z.output<typeof row>, approval?: string) =>
      checked(api.invoke('agent_plugins.remove', { pluginId, archiveDigests }, approval), z.object({ pluginId: z.string(), removedDigests: z.array(z.string()) })),
  };
}
