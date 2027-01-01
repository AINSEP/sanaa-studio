import { pluginServers } from './roster.js';
import { resolve } from 'node:path';
import {
  AgentPluginChangedSincePreviewError, AgentPluginInstallError, AgentPluginNotFoundError, AgentPluginNotInstalledError,
  AgentPluginNotUninstallableError, createAgentPluginLayout, createAgentPluginLifecycle,
} from '@jini-ai/agent-plugins/lifecycle';
import { createYauzlAgentPluginArchiveReader } from '@jini-ai/agent-plugins/lifecycle/yauzl';
import { decodeSkillBase64, SkillInputError } from '@jini-ai/agentic/skills/install';
import { createNodeAgentPluginEffects } from '@jini-ai/node-adapters/agent-plugins';
import { writeJsonFileAtomicAsync, withFileLock } from '@jini-ai/platform/fs';
import { readBootIdentity } from '@jini-ai/platform/fs/file-lock';
import { Refusal } from '@sanaa/contracts';
import yauzl from 'yauzl';
import type { AgentPlugins } from './tools.js';

const workspaceId = 'studio-owner';
const archiveReader = createYauzlAgentPluginArchiveReader({ yauzl });

function unavailable(): never {
  throw new Refusal('unavailable', 'This operation requires an agent plugin host service.');
}

async function pluginAction<T>(operation: () => Promise<T>) {
  try { return await operation(); }
  catch (error) {
    if (error instanceof AgentPluginInstallError || error instanceof SkillInputError) {
      throw new Refusal('invalid_input', 'The agent plugin archive or its checksum is invalid.');
    }
    if (error instanceof AgentPluginNotFoundError || error instanceof AgentPluginNotInstalledError) {
      throw new Refusal('not_found', 'Agent plugin not found.');
    }
    if (error instanceof AgentPluginChangedSincePreviewError || error instanceof AgentPluginNotUninstallableError) {
      throw new Refusal('conflict', 'The agent plugin cannot be removed with this approval. Reload the list.');
    }
    throw error;
  }
}

export function openAgentPlugins(root: string): AgentPlugins & { servers(): ReturnType<typeof pluginServers> } {
  const layout = createAgentPluginLayout({ root: resolve(root, 'agent-plugins') });
  const { root: workspaceRoot } = layout.forWorkspace({ workspaceId });
  const lifecycle = createAgentPluginLifecycle({
    ...createNodeAgentPluginEffects({ writeJsonFileAtomicAsync, withFileLock, readBootIdentity }),
    layout, productName: 'Studio', extensionNamespace: 'jini', bundledArchiveMagic: 'sanaa-agent-plugin',
    retiredBundledPlugins: new Map(), deliveryMode: 'pointer',
    formatPluginToolPointer: ({ pluginId, skill, file }) => JSON.stringify({ pluginId, skill, file }),
    // Uploads and read-only guidance do not issue outbound requests or start plugin processes.
    fetch: unavailable, outboundGuard: { assertAllowed: unavailable },
    mcpProvisioning: { provision: unavailable, setEnabled: unavailable, remove: unavailable, notifyRosterChanged: unavailable },
  });
  return {
    servers: () => pluginServers(lifecycle, workspaceRoot),
    async list() {
      const rows = await lifecycle.listInstalledAgentPluginsWithState({ workspaceRoot });
      return Promise.all(rows.map(async ({ plugin, verdict }) => ({
        pluginId: plugin.pluginId, version: plugin.version ?? null, description: plugin.description ?? null,
        skills: plugin.skills.map(skill => skill.name),
        enabled: verdict.verdict === 'active',
        archiveDigests: (await lifecycle.previewAgentPluginUninstall({ layout, workspaceId, pluginId: plugin.pluginId })).archiveDigests,
      })));
    },
    install: input => pluginAction(async () => {
      const archive = decodeSkillBase64({ value: input.archiveBase64 }, { maxBytes: lifecycle.maxAgentPluginInstallArchiveBytes({}) });
      const installed = await lifecycle.installAgentPlugin({ archive, expectedSha256: input.sha256, archiveReader, layout, workspaceId },
        { pruneSupersededRevisions: false });
      return { pluginId: installed.pluginId, digest: installed.archiveDigest,
        enabled: await lifecycle.isAgentPluginEnabled({ workspaceRoot, pluginId: installed.pluginId }) };
    }),
    setEnabled: (input, caller) => pluginAction(async () => {
      const result = await lifecycle.setAgentPluginEnabled({ ...input, workspaceId, actor: workspaceId + ':' + caller });
      return { pluginId: result.pluginId, enabled: result.enabled };
    }),
    remove: ({ pluginId, archiveDigests }) => pluginAction(() => lifecycle.uninstallAgentPlugin({ layout, workspaceId, pluginId },
      { confirmedPreview: { pluginId, archiveDigests, versions: [] } })),
    async read({ pluginId, skill, file }) {
      const [entry] = await lifecycle.listInstalledAgentPluginsWithState({ workspaceRoot }, { pluginId, enabledOnly: true });
      if (!entry) throw new Refusal('not_found', 'Enabled agent plugin not found.');
      const owned = entry.plugin.skills.find(item => item.name === skill);
      if (!owned) throw new Refusal('not_found', 'Agent plugin skill not found.');
      return lifecycle.readInstalledSkillFile({ packageRoot: entry.plugin.packageRoot, skillPath: owned.skillPath }, { file });
    },
  };
}
