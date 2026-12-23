import { Fragment } from 'react';
import { useT } from '@jini-ai/ui';
import { useAsyncAction } from '@jini-ai/ui/panel-kit';
import { approvalCard, type ApprovalSentence } from '@sanaa/contracts';
import type { Session } from './hooks.js';

/** What a pending approval asks for: the tool's own label when it has one, else its ID. */
export function approvalTitle(entry: { tool: string; label?: string }, t: (key: string) => string) {
  if (entry.label) return t(entry.label);
  return entry.tool === 'brand.delete' ? t('Delete brand kit') : entry.tool;
}

const directionControls = /[\u202a-\u202e\u2066-\u2069]/g;
/**
 * Embeddings, overrides and isolates show text in another order than it is stored in, and a stray one can end the box
 * around a name, so each is written out instead.
 */
export function visibleText(text: string) {
  return text.replace(directionControls, char => '\\u' + char.charCodeAt(0).toString(16));
}

/** The owner's own text, boxed off so that it cannot be read as Studio's wording. */
function Name({ text, t }: { text: string; t: (key: string) => string }) {
  return text.trim() ? <bdi className="approval-name">{visibleText(text)}</bdi> : <em>{t('No name')}</em>;
}

function slot(value: ApprovalSentence['values'][string], t: (key: string) => string) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return <Name text={value} t={t}/>;
  return value.map((name, index) => <Fragment key={index}>{index > 0 && ', '}<Name text={name} t={t}/></Fragment>);
}

/** Only Studio's template is split into slots, so a name that looks like a slot stays text. */
function sentenceParts({ sentence, values }: ApprovalSentence, t: (key: string) => string) {
  return t(sentence).split(/(\{\w+\})/).map((part, index) => {
    const value = part.startsWith('{') ? values[part.slice(1, -1)] : undefined;
    return <Fragment key={index}>{value === undefined ? part : slot(value, t)}</Fragment>;
  });
}

/** What one approval will do, and the exact input it is bound to. The chat card and the Studio card both show this. */
export function ApprovalSummary({ entry, t }: {
  entry: { tool: string; label?: string; subject?: ApprovalSentence; input?: unknown }; t: (key: string) => string;
}) {
  const { subject, input } = entry;
  return <>
    <p className="approval-sentence">{subject ? sentenceParts(subject, t) : approvalTitle(entry, t)}</p>
    <details className="approval-input" open={!subject?.complete}>
      <summary>{t('Exact request')}</summary><pre>{visibleText(JSON.stringify(input, null, 2))}</pre>
    </details>
  </>;
}

/** One answer at a time. Session calls report their own failures, so there is no error to describe. */
export function useDecision() {
  const { saving, run } = useAsyncAction();
  const send = (action: () => Promise<unknown>) => run({ action: async () => { await action(); }, describeError: () => '' });
  return { pending: saving, send };
}

export function ApprovalCard({ args, result, status, invoke, useTHook = useT }: {
  args: unknown; result?: string; status: string; invoke: Session['invoke']; useTHook?: typeof useT;
}) {
  const t = useTHook();
  const decision = useDecision();
  const parsed = approvalCard.safeParse(args);
  if (!parsed.success) return null;
  const entry = parsed.data;
  const respond = (approve: boolean) => decision.send(() => invoke('chat.approval.respond', { id: entry.id, approve }));
  return <section className="chat-approval" aria-label={t('Review agent request')}>
    <strong>{t('Review agent request')}</strong>
    <ApprovalSummary entry={entry} t={t}/>
    {status === 'executing' ? <div className="chat-approval-actions">
      <button type="button" disabled={decision.pending} onClick={() => respond(true)}>{t('Approve once')}</button>
      <button type="button" disabled={decision.pending} onClick={() => respond(false)}>{t('Decline')}</button>
    </div> : <p>{result ?? t('This approval is no longer pending.')}</p>}
  </section>;
}
