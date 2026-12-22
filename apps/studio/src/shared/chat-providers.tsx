import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { ChatPaneAgent, ChatPaneAgentSelection } from '@jini-ai/chat/react/chat-pane';
import { chatEffort, providerId, providerStatuses, type ProviderStatus } from '@sanaa/contracts';
import { providerFor } from './chat-transport.js';
import { parsePreferenceJson, readPreference, savePreference } from './preferences.js';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const snapshot = z.object({ providers: providerStatuses, selected: providerId });
const names = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI', opencode: 'OpenCode', 'external-driver': 'External driver (test only)' } as const;
const pickerAgent = z.enum(['local', 'claude', 'codex', 'gemini-cli', 'opencode']);
const pending: ProviderStatus[] = [
  { id: 'claude', installed: false, auth: 'unknown' }, { id: 'codex', installed: false, auth: 'unknown' },
  { id: 'opencode', installed: false, auth: 'unknown' }, { id: 'gemini', installed: false, auth: 'unsupported' },
];
const ready = (row: ProviderStatus) => row.installed && row.auth === 'signed-in';

export function useChatInventory(api: StudioApi, enabled: boolean) {
  const [providers, setProviders] = useState(pending);
  const [selection, setSelection] = useState<ChatPaneAgentSelection>({ agentId: 'local' });
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState<false | keyof typeof failures>(false);
  const { save, confirmed, choice } = useProviderSave({ api, setSelection, setFailed });
  const changed = useRef(false);
  const started = useRef(false);
  const rescan = useCallback(async (refresh = true) => {
    setChecking(true);
    setFailed(false);
    try {
      const result = await api.invoke('chat.providers', { refresh });
      const state = snapshot.parse(result.ok ? result.value : undefined);
      setProviders(state.providers);
      confirmed.current = restoreSelection(state.selected);
      if (!changed.current) setSelection(confirmed.current);
    } catch { setFailed('check'); }
    finally { setChecking(false); }
  }, [api, confirmed]);
  useEffect(() => {
    if (enabled && !started.current) { started.current = true; void rescan(false); }
  }, [enabled, rescan]);
  function select(next: ChatPaneAgentSelection) {
    changed.current = true;
    choice(next);
    save(next);
  }
  return { providers, selection, checking, failed, rescan, select };
}

const failures = {
  check: 'Studio could not check CLI sign-in.',
  select: 'Studio could not switch the CLI. Your previous choice is still selected. Try again.',
};

/** The chat picker goes back silently after a refused switch, so the chat says why. */
export function switchFailure(failed: ReturnType<typeof useChatInventory>['failed']) {
  return failed === 'select' ? failures.select : undefined;
}

/** Saves picks in order, and puts the server's selection back when the latest one is refused. */
function useProviderSave({ api, setSelection, setFailed }: {
  api: StudioApi; setSelection(next: ChatPaneAgentSelection): void;
  setFailed(update: (current: false | keyof typeof failures) => false | keyof typeof failures): void;
}) {
  const saves = useRef(Promise.resolve());
  const picks = useRef(0);
  const confirmed = useRef<ChatPaneAgentSelection>({ agentId: 'local' });
  function choice(next: ChatPaneAgentSelection) {
    setSelection(next);
    savePreference('chat.runtime', JSON.stringify(next));
  }
  function save(next: ChatPaneAgentSelection) {
    const pick = ++picks.current;
    const provider = providerFor(next.agentId);
    setFailed(current => current === 'select' ? false : current);
    saves.current = saves.current.then(async () => {
      const result = await api.invoke('chat.provider.select', { provider }).catch(() => undefined);
      if (result?.ok) confirmed.current = next;
      else if (pick === picks.current) {
        choice(confirmed.current);
        setFailed(() => 'select');
      }
    });
  }
  return { save, confirmed, choice };
}

function restoreSelection(server: string): ChatPaneAgentSelection {
  const choice = z.object({ agentId: pickerAgent, reasoning: chatEffort.optional() });
  const saved = choice.safeParse(parsePreferenceJson({ s: readPreference('chat.runtime', 'null') })).data;
  // The server keeps the last selection, so it wins over this browser session's copy.
  const restored = pickerAgent.safeParse(server === 'gemini' ? 'gemini-cli' : server);
  if (!restored.success) return saved ?? { agentId: 'local' };
  const reasoning = saved?.agentId === restored.data ? saved.reasoning : undefined;
  return { agentId: restored.data, ...(reasoning ? { reasoning } : {}) };
}

type Translate = ReturnType<typeof useT>;
export function providerAgents({ providers, t }: { providers: ProviderStatus[]; t: Translate }): ChatPaneAgent[] {
  const local = { id: 'local', name: t('Local tool console'), available: true };
  return [local, ...providers.map(row => runtimeAgent(row, t))];
}
function runtimeAgent(row: ProviderStatus, t: Translate): ChatPaneAgent {
  const name = t(names[row.id]);
  if (row.id === 'gemini') return { id: 'gemini-cli', name, version: t('Consumer sign-in retired') };
  const reasoningOptions = row.installed && row.id !== 'opencode' ? [
    { id: 'medium', label: t('Medium') }, { id: 'low', label: t('Low') }, { id: 'high', label: t('High') },
  ] : undefined;
  return { id: row.id, name, version: modelStatus(row, t), reasoningOptions };
}

function modelStatus(row: ProviderStatus, t: Translate) {
  const status = t(runtimeStatus(row));
  return row.model ? row.model + ' · ' + status : status;
}

function runtimeStatus(row: ProviderStatus) {
  return row.installed ? authKey(row) : 'Not installed';
}

function authKey(row: ProviderStatus) {
  if (row.auth === 'unsupported') return 'Consumer sign-in retired';
  if (row.auth === 'signed-in') return 'Signed in';
  if (row.auth !== 'signed-out') return 'Sign-in unverified';
  return row.id === 'opencode' ? 'CLI sign-in needed. Run `opencode auth login` and choose SubQ.' : 'CLI sign-in needed';
}

export function ProviderCard({ model, useTHook = useT }: { model: ReturnType<typeof useChatInventory>; useTHook?: typeof useT }) {
  const t = useTHook();
  return <section className="chat-providers" aria-label={t('CLI providers')}>
    <div className="chat-provider-heading">
      <strong>{t('CLI providers')}</strong>
      <button type="button" onClick={() => model.rescan()} disabled={model.checking}>{t('Recheck sign-in')}</button>
    </div>
    {model.checking ? <p role="status">{t('Checking installed CLIs…')}</p> : <ProviderList rows={model.providers} useTHook={useTHook}/>}
    {model.failed && <p role="status">{t(failures[model.failed])}</p>}
    {!model.checking && !model.providers.some(ready) && <ProviderSetup useTHook={useTHook}/>}
  </section>;
}
function ProviderList({ rows, useTHook = useT }: { rows: ProviderStatus[]; useTHook?: typeof useT }) {
  const t = useTHook();
  return <ul>{rows.map(row => <li key={row.id}>{t(names[row.id])} · {t(row.installed ? 'Installed' : 'Not installed')}{row.model ? ' · ' + row.model : ''} · {t(authKey(row))}</li>)}</ul>;
}
function ProviderSetup({ useTHook = useT }: { useTHook?: typeof useT }) {
  const t = useTHook();
  return <div className="chat-setup">
    <strong>{t('Connect a subscription CLI')}</strong>
    <p>{t('In your terminal, install one CLI if needed, then sign in with your subscription.')}</p>
    <p>{t('Claude Code')}<br/><code>npm install -g @anthropic-ai/claude-code</code><br/><code>claude auth login</code></p>
    <p>{t('Codex CLI')}<br/><code>npm install -g @openai/codex</code><br/><code>codex login</code> {t('and choose Sign in with ChatGPT.')}</p>
    <p>{t('OpenCode')}<br/><code>opencode auth login</code> {t('and choose SubQ.')}</p>
    <p>{t('Gemini CLI no longer serves individual Google subscriptions. Use Claude Code or Codex CLI for model chat.')}</p>
    <p>{t('Then recheck sign-in. In the meantime, search in plain words, use /describe TOOL, or use /invoke with a typed call.')}</p>
  </div>;
}
