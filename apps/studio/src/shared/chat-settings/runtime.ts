import { useState } from 'react';
import type { useT } from '@jini-ai/ui';
import { useChatPaneRuntimeInventory, type ChatPaneAgent, type ChatPaneRuntimeAccess } from '@jini-ai/chat/react/chat-pane';
import { chatAgent, type ChatAgent, type ProviderStatus } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../api.js';
import { modelStatus, providerAgents, providerName, runtimeAgent } from '../chat-providers.js';

const inventory = z.object({ agents: z.array(chatAgent) });

/** Jini's inventory effects over Studio's agent routes. */
export function runtimeAccess(api: StudioApi): ChatPaneRuntimeAccess {
  async function agents(path: string, options?: RequestInit) {
    const response = await api.request(path, options);
    if (!response.ok) throw new Error('The assistant could not reach the local server.');
    return inventory.parse(await response.json()).agents as ChatPaneAgent[];
  }
  return {
    listAgents: () => agents('/api/agents'),
    rescanAgents: () => agents('/api/agents/rescan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
    daemonOnline: async () => (await api.request('/api/health')).ok,
  };
}

/** The runtimes and their models, read from the first time the chat is shown and then kept up to date by Jini. */
export function useRuntimeAgents({ api, enabled }: { api: StudioApi; enabled: boolean }, useInventoryHook = useChatPaneRuntimeInventory) {
  const [access] = useState(() => runtimeAccess(api));
  const [started, setStarted] = useState(enabled);
  if (enabled && !started) setStarted(true);
  return useInventoryHook(started ? { access } : {});
}

type Translate = ReturnType<typeof useT>;
/** Jini's rows under Studio's names, each with Studio's model pin and sign-in status. */
export function pickerAgents({ agents, providers, t }: { agents: readonly ChatPaneAgent[]; providers: ProviderStatus[]; t: Translate }) {
  if (!agents.length) return providerAgents({ providers, t });
  const rows = agents.map(agent => labelled(agent as ChatAgent, providers, t));
  // Jini's agents route drops a retired runtime, so the page adds that row from the sign-in status.
  const retired = providers.filter(row => row.id === 'gemini' && !rows.some(listed => listed.id === row.id));
  return [...rows, ...retired.map(row => runtimeAgent(row, t))];
}
function labelled(agent: ChatAgent, providers: ProviderStatus[], t: Translate): ChatPaneAgent {
  const efforts = <Row extends { label: string }>(rows?: readonly Row[]) => rows?.map(row => ({ ...row, label: t(row.label) }));
  // Every CLI keeps its row and Studio's status text, installed or not. Jini would hide one marked unavailable
  // and shorten "signed out" to its own wording.
  const { authStatus: _, available: __, ...rest } = agent;
  const base = rest as ChatPaneAgent;
  if (agent.id === 'local') return { ...base, name: t('Local tool console') };
  const row = providers.find(entry => entry.id === agent.id);
  return {
    ...base,
    ...(row ? { name: t(providerName(row.id)), version: modelStatus(row, t) } : {}),
    ...(agent.reasoningOptions ? { reasoningOptions: efforts(agent.reasoningOptions)! } : {}),
    ...(agent.models ? { models: agent.models.map(model => ({ ...model, ...(model.reasoning ? { reasoning: efforts(model.reasoning)! } : {}) })) as NonNullable<ChatPaneAgent['models']> } : {}),
  };
}
