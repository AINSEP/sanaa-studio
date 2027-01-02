import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { ChatPaneAgent } from '@jini-ai/chat/react/chat-pane';
import { providerId, providerStatuses, type ProviderId, type ProviderStatus } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from './api.js';

const snapshot = z.object({ providers: providerStatuses, selected: providerId });
const names = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI', opencode: 'OpenCode', 'external-driver': 'External driver (test only)' } as const;
export const providerName = (id: ProviderStatus['id']) => names[id];
/** `unchecked`: the check of this CLI never answered. */
type Row = ProviderStatus & { unchecked?: true };
const pending: ProviderStatus[] = [
  { id: 'claude', installed: false, auth: 'unknown', checking: true }, { id: 'codex', installed: false, auth: 'unknown', checking: true },
  { id: 'opencode', installed: false, auth: 'unknown', checking: true }, { id: 'gemini', installed: false, auth: 'unsupported', checking: true },
];
const ready = (row: ProviderStatus) => row.installed && row.auth === 'signed-in';

/** The CLIs and their sign-in, and the provider a chat with no choice of its own uses. */
export function useChatInventory(api: StudioApi, enabled: boolean) {
  const [providers, setProviders] = useState<Row[]>(pending);
  const [selected, setSelected] = useState<ProviderId>('local');
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState<false | keyof typeof failures>(false);
  const started = useRef(false);
  const rescan = useCallback(async (refresh = true) => {
    setChecking(true);
    setFailed(false);
    const read = async (query: { refresh: boolean; early?: boolean }) => {
      const result = await api.invoke('chat.providers', query);
      const state = snapshot.parse(result.ok ? result.value : undefined);
      setProviders(state.providers);
      setSelected(state.selected);
      return state.providers;
    };
    try {
      // The selected CLI answers first and is shown at once; a second read waits for the others.
      const rows = await read({ refresh, early: true });
      setChecking(false);
      if (rows.some(row => row.checking)) await read({ refresh: false });
    } catch {
      setFailed('check');
      // No answer is coming for a row that was still being checked.
      setProviders(rows => rows.map(row => row.checking ? { id: row.id, installed: false, auth: 'unknown', unchecked: true } : row));
    }
    finally { setChecking(false); }
  }, [api]);
  useEffect(() => {
    if (enabled && !started.current) { started.current = true; void rescan(false); }
  }, [enabled, rescan]);
  return { providers, selected, checking, failed, rescan };
}

const failures = {
  check: 'Studio could not check CLI sign-in.',
  select: 'Studio could not switch the CLI. Your previous choice is still selected. Try again.',
};

/** The chat picker goes back silently after a refused switch, so the chat says why. */
export function switchFailure(failed: ReturnType<typeof useChatInventory>['failed']) {
  return failed === 'select' ? failures.select : undefined;
}

type Translate = ReturnType<typeof useT>;
export function providerAgents({ providers, t }: { providers: ProviderStatus[]; t: Translate }): ChatPaneAgent[] {
  const local = { id: 'local', name: t('Local tool console'), available: true };
  // The external driver is for tests, so the picker never lists it.
  return [local, ...providers.filter(row => row.id !== 'external-driver').map(row => runtimeAgent(row, t))];
}
/** A row built from sign-in status alone: before Jini's model list arrives, and for a retired CLI. */
export function runtimeAgent(row: Row, t: Translate): ChatPaneAgent {
  const name = t(names[row.id]);
  if (row.id === 'gemini') return { id: row.id, name, retiredReason: t('Consumer sign-in retired') };
  return { id: row.id, name, version: modelStatus(row, t) };
}

export function modelStatus(row: Row, t: Translate) {
  const status = t(runtimeStatus(row));
  return row.model ? row.model + ' · ' + status : status;
}

function runtimeStatus(row: Row) {
  if (row.checking) return 'Checking…';
  if (row.unchecked) return 'Status not known';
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
    {!model.checking && !model.providers.some(row => ready(row) || row.checking) && <ProviderSetup useTHook={useTHook}/>}
  </section>;
}
function ProviderList({ rows, useTHook = useT }: { rows: Row[]; useTHook?: typeof useT }) {
  const t = useTHook();
  return <ul>{rows.map(row => <li key={row.id}>{t(names[row.id])} · {row.checking || row.unchecked ? t(runtimeStatus(row)) : <>
    {t(row.installed ? 'Installed' : 'Not installed')}{row.model ? ' · ' + row.model : ''} · {t(authKey(row))}</>}</li>)}</ul>;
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
