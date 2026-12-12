import type { FormEvent, ReactNode } from 'react';
import { useT } from '@jini-ai/ui';

export function Fields({ title, onSubmit, children, button, primary, disabled, useTHook = useT }: {
  title?: string; onSubmit(data: FormData): void; children: ReactNode; button: string; primary?: boolean; disabled?: boolean; useTHook?: typeof useT;
}) {
  const t = useTHook();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!disabled) onSubmit(new FormData(event.currentTarget));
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

export const listResponse = <T extends import('zod').ZodType>(item: T) => z.object({ items: z.array(item), next: z.uuid().optional() });
import { z } from 'zod';
