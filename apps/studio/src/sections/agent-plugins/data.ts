import { refuse } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { checked, guidance, section } from '../../shared/extension-data.js';
import { readArchive } from './archive.js';

const active = z.object({ pluginId: z.string(), enabled: z.boolean() });
const installed = active.extend({ digest: z.string() });
const row = active.extend({ description: z.string().nullable(), version: z.string().nullable(), archiveDigests: z.array(z.string()),
  skills: z.array(z.string()) });

export function agentPluginsData(api: StudioApi) {
  const install = (archiveBase64: string, sha256: string) => checked(api.invoke('agent_plugins.install', { archiveBase64, sha256 }), installed);
  const list = section(() => api.invoke('agent_plugins.list', {}), row);
  return { ...list, examples: [{ pluginId: 'studio-docs', name: 'Microsoft Learn' }],
    installExample: () => checked(api.invoke('agent_plugins.install_example', {}), installed),
    /** A file the browser can no longer read, such as one moved since it was chosen, is refused like any other. */
    installFile: async (file: Blob) => {
      const archive = await readArchive(file).catch(() => undefined);
      if (!archive) return refuse('invalid_input', 'This ZIP file could not be read. Choose it again.');
      return install(archive.archiveBase64, archive.sha256);
    },
    setEnabled: (pluginId: string, enabled: boolean) => checked(api.invoke('agent_plugins.set_enabled', { pluginId, enabled }), active),
    read: (pluginId: string, skill: string, file?: string) => checked(api.invoke('agent_plugins.read_skill', { pluginId, skill, file }), guidance),
    remove: ({ pluginId, archiveDigests }: z.output<typeof row>, approval?: string) =>
      checked(api.invoke('agent_plugins.remove', { pluginId, archiveDigests }, approval), z.object({ pluginId: z.string(), removedDigests: z.array(z.string()) })),
  };
}
