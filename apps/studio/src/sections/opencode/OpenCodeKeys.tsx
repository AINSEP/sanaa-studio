import { useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { LoadFailureNotice } from '@jini-ai/ui/panel-kit';
import { Button, SecretInput, TextField } from '@jini-ai/ui-kit/react';
import { failureText, type SectionSession } from '../../shared/use-section.js';
import { openCodeKeys } from './client.js';

type Client = ReturnType<typeof openCodeKeys>;
type Provider = Extract<Awaited<ReturnType<Client['list']>>, { ok: true }>['value']['providers'][number];

/**
 * The owner's card for OpenCode provider keys. Typed values live only in this component: they are never prefilled,
 * never part of a chat or page snapshot, and are dropped as soon as they are sent.
 */
export function OpenCodeKeys({ session }: { session: SectionSession }) {
  const t = useT();
  const { providers, failure, busy, load, save } = useProviderKeys(session);
  const [providerId, setProviderId] = useState('');
  const chosen = providers?.find(row => row.providerId === providerId);
  const saved = providers?.filter(row => row.saved).map(row => row.label).join(', ');
  return <section className="panel section-add" aria-labelledby="opencode-keys-title">
    <h2 id="opencode-keys-title">{t('OpenCode provider keys')}</h2>
    <p>{t('Save an API key to use that provider’s models with OpenCode. Studio keeps it encrypted on this computer and does not show it again.')}</p>
    <p><strong>{t('Programs that OpenCode starts can read the key. Save one only if you trust OpenCode, its settings and the commands it runs.')}</strong></p>
    {failure && <LoadFailureNotice size="inline" message={t('Studio could not load this.')} detail={t(failure)}
      onRetry={() => void load()} retryLabel={t('Try again')} retryingLabel={t('Trying again…')}/>}
    {!providers && !failure && <p role="status">{t('Loading…')}</p>}
    {providers && <>
      {saved && <p>{t('Keys saved for: {names}', { names: saved })}</p>}
      <label>{t('Provider')}<select name="opencodeProvider" value={providerId} onChange={event => setProviderId(event.currentTarget.value)}>
        <option value="">{t('Choose a provider')}</option>
        {providers.map(row => <option key={row.providerId} value={row.providerId}>
          {row.saved ? t('{name} (key saved)', { name: row.label }) : row.label}</option>)}
      </select></label>
      {chosen && <KeyForm key={chosen.providerId} provider={chosen} busy={busy} save={values => save(chosen, values)}/>}
    </>}
  </section>;
}

function useProviderKeys({ api, setNotice, setSuccess }: SectionSession) {
  const t = useT();
  const client = useMemo(() => openCodeKeys(api), [api]);
  const [read, setRead] = useState<{ providers?: Provider[]; failure?: string }>({});
  const [busy, setBusy] = useState(false);
  const show = useCallback((reply: Awaited<ReturnType<Client['list']>>) =>
    setRead(reply.ok ? { providers: reply.value.providers } : { failure: reply.message }), []);
  const load = () => client.list().then(show);
  useEffect(() => { void client.list().then(show); }, [client, show]);
  async function save(provider: Provider, values: Record<string, string>) {
    setBusy(true);
    try {
      const result = await client.save(provider.providerId, values);
      if (!result.ok) return setNotice(failureText(result, t));
      setSuccess(t('Key saved for {name}.', { name: provider.label }));
      await load();
      // Ask the installed CLIs again, so a saved key counts without restarting Studio.
      await api.invoke('chat.providers', { refresh: true }).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }
  return { ...read, busy, load, save };
}

/** One empty field per value the provider declares. Sending clears them, whatever the answer is. */
function KeyForm({ provider, busy, save }: { provider: Provider; busy: boolean; save(values: Record<string, string>): Promise<unknown> }) {
  const t = useT();
  const [values, setValues] = useState<Record<string, string>>({});
  const filled = (name: string) => Boolean(values[name]?.trim());
  const groups = provider.requiredOneOf;
  const ready = Object.values(values).some(value => value.trim())
    && provider.fields.every(field => !field.required || filled(field.name))
    && (!groups || groups.some(group => group.every(filled)));
  const label = (name: string) => provider.fields.find(field => field.name === name)?.label ?? name;
  const type = (name: string, value: string) => setValues(current => ({ ...current, [name]: value }));
  function submit() {
    const entered = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()));
    setValues({});
    void save(entered);
  }
  return <form onSubmit={event => { event.preventDefault(); submit(); }}>
    {provider.saved && <p>{t('A key is saved for {name}. Saving again replaces everything saved for it.', { name: provider.label })}</p>}
    {provider.helpUrl && <p><a href={provider.helpUrl} target="_blank" rel="noreferrer">{t('Where to get this key')}</a></p>}
    {groups && <p>{t('Fill in one of these sets: {sets}.', { sets: groups.map(group => group.map(label).join(' + ')).join('; ') })}</p>}
    {provider.fields.map(field => {
      const name = field.required || groups ? field.label : t('{name} (optional)', { name: field.label });
      return field.secret
        ? <label key={field.name}>{name}<SecretInput label={name} name="secretValue" autoComplete="off" value={values[field.name] ?? ''}
          toggleLabels={{ show: t('Show the value'), hide: t('Hide the value') }} onChange={event => type(field.name, event.currentTarget.value)}/></label>
        : <TextField key={field.name} label={name} value={values[field.name] ?? ''}
          onValueChange={({ value }) => type(field.name, value)}/>;
    })}
    <div className="section-actions">
      <Button type="submit" className="button-primary" disabled={busy || !ready}>{t('Save key')}</Button>
    </div>
  </form>;
}
