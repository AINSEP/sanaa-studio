import { useRef, type FormEvent, type ReactNode } from 'react';
import { useT } from '@jini-ai/ui';

type Submit = (data: FormData) => unknown;
/** With `once`, sending the same values again is ignored until the first send has been answered. */
export function useSubmit(onSubmit: Submit, once = false) {
  const waiting = useRef(new Set<string>());
  return (data: FormData) => {
    if (!once) return void onSubmit(data);
    const values = JSON.stringify([...data]);
    if (waiting.current.has(values)) return;
    waiting.current.add(values);
    void Promise.resolve(onSubmit(data)).finally(() => { waiting.current.delete(values); });
  };
}

export function Fields({ title, onSubmit, children, button, primary, disabled, once, useTHook = useT }: {
  title?: string; onSubmit: Submit; once?: boolean; children: ReactNode; button: string; primary?: boolean; disabled?: boolean; useTHook?: typeof useT;
}) {
  const t = useTHook();
  const send = useSubmit(onSubmit, once);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!disabled) send(new FormData(event.currentTarget));
  };
  return <form className="fields" onSubmit={submit}>
    {title && <strong>{t(title)}</strong>}{children}<button type="submit" disabled={disabled} className={primary ? 'button-primary' : undefined}>{t(button)}</button>
  </form>;
}
export const field = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
export const optionalId = (data: FormData, key: string) => field(data, key) || null;

export function SelectEntity({ name, label, values, optional, useTHook = useT }: {
  name: string; label: string; values: { id: string; name: string }[]; optional?: boolean; useTHook?: typeof useT;
}) {
  const t = useTHook();
  return <label>{t(label)}<select name={name} required={!optional} data-agent-element={name}>
    <option value="">{optional ? t('Root') : t('Choose…')}</option>
    {values.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
  </select></label>;
}

