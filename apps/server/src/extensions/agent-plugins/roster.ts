import { planAgentPluginMcpFederation } from '@jini-ai/agent-plugins/connect';
import type { createAgentPluginLifecycle } from '@jini-ai/agent-plugins/lifecycle';

type Lifecycle = ReturnType<typeof createAgentPluginLifecycle>;

// Derive the roster at use time so a removed, replaced or disabled package cannot leave a live grant.
export async function pluginServers(lifecycle: Lifecycle, workspaceRoot: string) {
  const installed = await lifecycle.listInstalledAgentPluginsWithState({ workspaceRoot });
  return (await Promise.all(installed.map(async ({ plugin, verdict }) => {
    const servers = await lifecycle.readInstalledMcpServers({ packageRoot: plugin.packageRoot });
    const plan = planAgentPluginMcpFederation({ servers, classifyTrust: ({ type }) =>
      type === 'streamable-http' ? 'auto-admit' : 'requires-confirmation',
    messages: { sseTransportUnsupported: () => 'Use streamable HTTP.', headersUnsupported: () => 'Use the vault.' } });
    return plan.toUpsert.filter(row => !row.headers && row.authMode === 'none' && !row.acceptsAccessToken)
      .map(row => ({ serverId: row.connectionId, url: row.url, enabled: verdict.verdict === 'active', pluginId: plugin.pluginId }));
  }))).flat();
}
