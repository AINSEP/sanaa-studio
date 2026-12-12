import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { ChatPaneAgent, ChatPaneAgentSelection } from '@jini-ai/chat/react/chat-pane';
import { chatEffort, providerId, providerStatuses, type ProviderStatus } from '@sanaa/contracts';
import { providerFor } from './chat-transport.js';
import { readPreference, savePreference } from './preferences.js';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const snapshot = z.object({ providers: providerStatuses, selected: providerId });
const names = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI' } as const;
const pending: ProviderStatus[] = [
  { id: 'claude', installed: false, auth: 'unknown' }, { id: 'codex', installed: false, auth: 'unknown' },
  { id: 'gemini', installed: false, auth: 'unsupported' },
];
const ready = (row: ProviderStatus) => row.installed && row.auth === 'signed-in';

export function useChatInventory(api: StudioApi, enabled: boolean) {
  const [providers, setProviders] = useState(pending);
  const [selection, setSelection] = useState<ChatPaneAgentSelection>({ agentId: 'local' });
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState(false);
  const saves = useRef(Promise.resolve());
  const changed = useRef(false);
  const started = useRef(false);
  const rescan = useCallback(async (refresh = true) => {
    setChecking(true);
    setFailed(false);
    try {
      const result = await api.invoke('chat.providers', { refresh });
      const state = snapshot.parse(result.ok ? result.value : undefined);
      setProviders(state.providers);
      if (!changed.current) setSelection(restoreSelection(state.selected));
    } catch { setFailed(true); }
    finally { setChecking(false); }
  }, [api]);
  useEffect(() => {
    if (enabled && !started.current) { started.current = true; void rescan(false); }
  }, [enabled, rescan]);
  function select(next: ChatPaneAgentSelection) {
    changed.current = true;
    setSelection(next);
    savePreference('chat.runtime', JSON.stringify(next));
    const provider = providerFor(next.agentId);
    saves.current = saves.current.then(async () => {
      const result = await api.invoke('chat.provider.select', { provider });
      if (!result.ok) setFailed(true);
    }).catch(() => setFailed(true));
  }
  return { providers, selection, checking, failed, rescan, select };
}

function restoreSelection(fallback: string): ChatPaneAgentSelection {
  const raw = readPreference('chat.runtime', 'null');
  const choice = z.object({ agentId: z.enum(['local', 'claude', 'codex', 'gemini-cli']), reasoning: chatEffort.optional() });
  try { return choice.safeParse(JSON.parse(raw)).data ?? { agentId: fallback === 'gemini' ? 'gemini-cli' : fallback }; }
  catch { return { agentId: fallback }; }
}

type Translate = ReturnType<typeof useT>;
export function providerAgents({ providers, t }: { providers: ProviderStatus[]; t: Translate }): ChatPaneAgent[] {
  const local = { id: 'local', name: t('Local tool console'), available: true };
  return [local, ...providers.map(row => runtimeAgent(row, t))];
}
function runtimeAgent(row: ProviderStatus, t: Translate): ChatPaneAgent {
  const name = t(names[row.id]);
  if (row.id === 'gemini') return { id: 'gemini-cli', name, version: t('Consumer sign-in retired') };
  const reasoningOptions = row.installed ? [
    { id: 'medium', label: t('Medium') }, { id: 'low', label: t('Low') }, { id: 'high', label: t('High') },
  ] : undefined;
  return { id: row.id, name, version: t(runtimeStatus(row)), reasoningOptions };
}

function runtimeStatus(row: ProviderStatus) {
  if (!row.installed) return 'Not installed';
  if (row.auth === 'signed-in') return 'Signed in';
  return row.auth === 'signed-out' ? 'Subscription sign-in needed' : 'Sign-in unverified';
}

export function ProviderCard({ model, useTHook = useT }: { model: ReturnType<typeof useChatInventory>; useTHook?: typeof useT }) {
  const t = useTHook();
  return <section className="chat-providers" aria-label={t('CLI providers')}>
    <div className="chat-provider-heading">
      <strong>{t('CLI providers')}</strong>
      <button type="button" onClick={() => model.rescan()} disabled={model.checking}>{t('Recheck sign-in')}</button>
    </div>
    {model.checking ? <p role="status">{t('Checking installed CLIs…')}</p> : <ProviderList rows={model.providers} useTHook={useTHook}/>}
    {model.failed && <p role="status">{t('Studio could not check CLI sign-in.')}</p>}
    {!model.checking && !model.providers.some(ready) && <ProviderSetup useTHook={useTHook}/>}
  </section>;
}
function ProviderList({ rows, useTHook = useT }: { rows: ProviderStatus[]; useTHook?: typeof useT }) {
  const t = useTHook();
  const status = (row: ProviderStatus) => row.auth === 'unsupported' ? t('Consumer sign-in retired')
    : row.auth === 'signed-in' ? t('Signed in') : row.auth === 'signed-out' ? t('Subscription sign-in needed') : t('Sign-in unverified');
  return <ul>{rows.map(row => <li key={row.id}>{t(names[row.id])} · {t(row.installed ? 'Installed' : 'Not installed')} · {status(row)}</li>)}</ul>;
}
function ProviderSetup({ useTHook = useT }: { useTHook?: typeof useT }) {
  const t = useTHook();
  return <div className="chat-setup">
    <strong>{t('Connect a subscription CLI')}</strong>
    <p>{t('In your terminal, install one CLI if needed, then sign in with your subscription.')}</p>
    <p>{t('Claude Code')}<br/><code>npm install -g @anthropic-ai/claude-code</code><br/><code>claude auth login</code></p>
    <p>{t('Codex CLI')}<br/><code>npm install -g @openai/codex</code><br/><code>codex login</code> {t('and choose Sign in with ChatGPT.')}</p>
    <p>{t('Gemini CLI no longer serves individual Google subscriptions. Use Claude Code or Codex CLI for model chat.')}</p>
    <p>{t('Then recheck sign-in. In the meantime, search in plain words, use /describe TOOL, or use /invoke with a typed call.')}</p>
  </div>;
}
