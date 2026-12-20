import { randomUUID } from 'node:crypto';
import { Refusal, json, type Invocation, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** `label` is an English catalog key that names the action on the owner's approval card. */
export type Approval = { id: string; tool: string; label?: string; input: z.output<typeof json>; expiresAt: number };
type Pending = Approval & { reply?: (approved: boolean) => void; inChat: boolean; approved: boolean; activation?: string };
/** `activation` tags an approval with the module activation that owns the tool, so uninstalling it revokes the approval. */
type Review = { caller: Invocation['caller']; risk: Risk; always?: boolean; tool: string; label?: string; input: unknown; approval?: string; activation?: string; onApproval?(entry: Approval): void };

/** `agentSelfApproval` is the test-host switch that lets the agent answer its own cards; it is off in normal use. */
export function createApprovals(now: () => number, options: { agentSelfApproval?: boolean } = {}) {
  const agentSelfApproval = options.agentSelfApproval === true;
  const pending = new Map<string, Pending>();
  const list = () => {
    for (const [key, entry] of pending) if (entry.expiresAt <= now()) pending.delete(key);
    return [...pending.values()];
  };
  return {
    agentSelfApproval,
    list: () => list().filter(entry => !entry.inChat).map(card),
    decide(required: Review) {
      if (required.approval) {
        const entry = list().find(entry => entry.id === required.approval);
        if (!matches(entry, required, agentSelfApproval)) throw new Refusal('approval_required', 'This approval is missing, expired, or belongs to different inputs.');
        pending.delete(entry!.id);
        return;
      }
      if (!needsApproval(required)) return;
      if (list().length >= 20) throw new Refusal('busy', 'Review pending approvals before requesting more.');
      const entry = { id: randomUUID(), tool: required.tool, label: required.label, input: json.parse(required.input), expiresAt: now() + 120_000,
        inChat: Boolean(required.onApproval), approved: false, activation: required.activation };
      pending.set(entry.id, entry);
      required.onApproval?.(card(entry));
      throw new Refusal('approval_required', 'Ask the owner to review approval ' + entry.id + ' in Studio.');
    },
    respond({ id, approve }: { id: string; approve: boolean }) {
      const entry = list().find(entry => entry.id === id);
      if (entry && !entry.inChat && !approve) { pending.delete(id); return { accepted: true }; }
      if (!entry?.reply) throw new Refusal('not_found', 'This approval is no longer pending.');
      entry.approved = approve;
      entry.reply(approve);
      return { accepted: true };
    },
    /** Drop every pending approval for a module activation. A chat run still waiting on one is declined. */
    revoke(activation: string) {
      for (const entry of [...pending.values()].filter(entry => entry.activation === activation)) {
        pending.delete(entry.id);
        entry.reply?.(false);
      }
    },
    wait(entry: Approval, signal: AbortSignal) { return waitForOwner(pending, { entry, signal, now }); },
  };
}

function waitForOwner(pending: Map<string, Pending>, { entry, signal, now }: { entry: Approval; signal: AbortSignal; now(): number }) {
  const request = pending.get(entry.id);
  if (!request?.inChat) return Promise.resolve(false);
  return new Promise<boolean>(resolve => {
    const finish = (approved: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', decline);
      request.reply = undefined;
      if (!approved) pending.delete(entry.id);
      resolve(approved);
    };
    const decline = () => finish(false);
    const timer = setTimeout(decline, Math.max(0, entry.expiresAt - now()));
    request.reply = finish;
    signal.addEventListener('abort', decline, { once: true });
    if (signal.aborted) decline();
  });
}

function card({ id, tool, label, input, expiresAt }: Pending): Approval { return { id, tool, ...(label ? { label } : {}), input, expiresAt }; }
function needsApproval(input: { caller: Invocation['caller']; risk: Risk; always?: boolean }) {
  return input.always || input.risk === 'spend' || (input.caller === 'agent' && input.risk === 'irreversible');
}
function matches(entry: Pending | undefined, required: Review, agentSelfApproval: boolean) {
  return (required.caller === 'owner' || agentSelfApproval) && entry?.tool === required.tool && entry.activation === required.activation && (!entry.inChat || entry.approved)
    && JSON.stringify(entry.input) === JSON.stringify(required.input);
}
