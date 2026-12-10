import { useT } from '@jini-ai/ui';
import { approvalCard } from '@sanaa/contracts';
import type { Session } from './hooks.js';

/** What a pending approval asks for: the tool's own label when it has one, else its ID. */
export function approvalTitle(entry: { tool: string; label?: string }, t: (key: string) => string) {
  if (entry.label) return t(entry.label);
  return entry.tool === 'brand.delete' ? t('Delete brand kit') : entry.tool;
}

export function ApprovalCard({ args, result, status, invoke, useTHook = useT }: {
  args: unknown; result?: string; status: string; invoke: Session['invoke']; useTHook?: typeof useT;
}) {
  const t = useTHook();
  const parsed = approvalCard.safeParse(args);
  if (!parsed.success) return null;
  const entry = parsed.data;
  const respond = (approve: boolean) => invoke('chat.approval.respond', { id: entry.id, approve });
  return <section className="chat-approval" aria-label={t('Review agent request')}>
    <strong>{t('Review agent request')}</strong>
    <p>{approvalTitle(entry, t)}</p>
    <pre>{JSON.stringify(entry.input, null, 2)}</pre>
    {status === 'executing' ? <div className="chat-approval-actions">
      <button type="button" onClick={() => respond(true)}>{t('Approve once')}</button>
      <button type="button" onClick={() => respond(false)}>{t('Decline')}</button>
    </div> : <p>{result ?? t('This approval is no longer pending.')}</p>}
  </section>;
}
