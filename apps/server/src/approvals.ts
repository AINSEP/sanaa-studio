import { randomUUID } from 'node:crypto';
import { APPROVAL_SELF_RESPONSE } from '@jini-ai/core';
import {
  confirm, createApprovalScopes, createPendingApprovalStore, execute, ForbiddenError, InMemoryTokenStore, plan,
  PlanStaleError, TokenAlreadyRedeemedError, TokenExpiredError, type ApprovalActivation, type GatewayDeps, type GatedMutationHooks, type PendingApprovalCard,
} from '@jini-ai/core/gated-mutations';
import { Refusal, json, type Invocation, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** `label` is an English catalog key that names the action on the owner's approval card. */
export type Approval = { id: string; tool: string; label?: string; input: z.output<typeof json>; expiresAt: number };
type Review = { caller: Invocation['caller']; risk: Risk; always?: boolean; tool: string; label?: string; input: unknown; approval?: string; activation?: string; onApproval?(entry: Approval): void };
type Details = { input: Approval['input']; label?: string; inChat: boolean };
type Reply = { id: string; approve: boolean };
type CardStore = ReturnType<typeof createPendingApprovalStore<boolean>>;
type Approvals = {
  list(): Approval[];
  decide(review: Review): Promise<void>;
  respond(input: Reply, caller?: Invocation['caller']): Promise<{ accepted: true }>;
  revoke(activation: string): void;
  wait(entry: Approval, signal: AbortSignal): Promise<boolean>;
};

const ownerPrincipalId = 'studio-owner';
const owner = { ownerPrincipalId };
const ids = { newId: randomUUID };
const scope = (pluginId: string) => ({ workspaceId: ownerPrincipalId, pluginId });
const select = (planId: string) => ({ planId, ownerPrincipalId });
const scheduler = {
  schedule: ({ callback, delayMs }: { callback(): void; delayMs: number }) => setTimeout(callback, delayMs),
  cancel: ({ handle }: { handle: unknown }) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function missingApproval() {
  return new Refusal('approval_required', 'This approval is missing, expired, or belongs to different inputs.');
}
function missingCard() {
  return new Refusal('not_found', 'This approval is no longer pending.');
}
function needsApproval(input: Review) {
  return input.always || input.risk === 'spend' || (input.caller === 'agent' && input.risk === 'irreversible');
}
function details(entry: PendingApprovalCard) { return entry.details as Details; }
function card(entry: PendingApprovalCard): Approval {
  const { input, label } = details(entry);
  return { id: entry.planId, tool: entry.domain, ...(label ? { label } : {}), input, expiresAt: Date.parse(entry.expiresAt) };
}

/** The gateway owns issuance, exact binding and one-time redemption. Studio owns the review policy. */
export function createApprovals(now: () => number, options: { agentSelfApproval?: boolean } = {}): Approvals {
  const agentSelfApproval = options.agentSelfApproval === true;
  const clock = { nowMs: now };
  // humanOnly: only the owner's authenticated reply path may answer a card, unless the test switch allows agent replies.
  const cards = createPendingApprovalStore<boolean>({ clock }, { humanOnly: !agentSelfApproval });
  const activations = createApprovalScopes({ ids });
  // Chat redispatch requires a positive reply. Non-chat cards can also be confirmed by retrying the tool.
  const approvedChat = new Set<string>();
  const reply = (input: Reply, caller: Invocation['caller']) => {
    answerCard(cards, { input, caller });
    const { id, approve } = input;
    const entry = cards.list(owner).find(entry => entry.planId === id);
    if (!approve) cards.dismiss(select(id));
    else if (entry && details(entry).inChat) approvedChat.add(id);
  };
  const list = () => {
    const pending = cards.list(owner);
    const live = new Set(pending.map(entry => entry.planId));
    for (const id of approvedChat) if (!live.has(id)) approvedChat.delete(id);
    return pending;
  };
  const gateway = (review: Review) => {
    const activation = review.activation === undefined ? undefined : activations.activate(scope(review.activation));
    return { deps: gatewayDeps(clock, cards), principalId: ownerPrincipalId, principalKind: 'user' as const, hooks: reviewHooks(review, activation) };
  };
  return {
    list: () => list().filter(entry => !details(entry).inChat).map(card),
    async decide(review) {
      const pending = list();
      if (review.approval) {
        const entry = pending.find(entry => entry.planId === review.approval);
        if (!canConfirm(entry, { review, agentSelfApproval, approvedChat })) throw missingApproval();
        await redeem(gateway(review), entry);
        approvedChat.delete(entry.planId);
      } else if (needsApproval(review)) {
        const issued = await plan(gateway(review));
        const entry = cards.list(owner).find(entry => entry.planId === issued.planId);
        if (!entry) throw missingApproval();
        review.onApproval?.(card(entry));
        throw new Refusal('approval_required', 'Ask the owner to review approval ' + issued.planId + ' in Studio.');
      }
    },
    async respond(input, caller = 'owner') {
      list();
      reply(input, caller);
      return { accepted: true };
    },
    revoke(activation) { activations.revoke(scope(activation)); list(); },
    wait(entry, signal) { return waitForOwner(cards, { entry, signal }); },
  };
}

/** Records one reply on a pending card. Jini refuses an agent's reply unless the store accepts one. */
function answerCard(cards: CardStore, { input, caller }: { input: Reply; caller: Invocation['caller'] }) {
  try {
    const recorded = cards.reply({ ...select(input.id), reply: input.approve }, caller === 'owner' ? { source: 'human' } : undefined);
    if (!recorded) throw missingCard();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === APPROVAL_SELF_RESPONSE.code) {
      throw new Refusal('approval_self_response', 'Only the owner can answer an approval card.');
    }
    throw error;
  }
}

function gatewayDeps(clock: GatewayDeps['clock'], cards: CardStore): GatewayDeps {
  return {
    clock, idGen: ids, generateToken: randomUUID, ttlSeconds: 120, tokens: new InMemoryTokenStore({}),
    authorize: async () => ({ allowed: true, reason: 'studio-dispatch' }),
    issuedApprovals: { ...cards, async save(issued, context) {
      if (cards.list(owner).length >= 20) throw new Refusal('busy', 'Review pending approvals before requesting more.');
      await cards.save(issued, context);
    } },
  };
}

function canConfirm(entry: PendingApprovalCard | undefined, { review, agentSelfApproval, approvedChat }: {
  review: Review; agentSelfApproval: boolean; approvedChat: ReadonlySet<string>;
}): entry is PendingApprovalCard {
  return !!entry && (review.caller === 'owner' || agentSelfApproval) && (!details(entry).inChat || approvedChat.has(entry.planId));
}
function reviewHooks(review: Review, activation?: ApprovalActivation): GatedMutationHooks<Details, void> {
  const input = json.parse(review.input);
  return {
    domain: review.tool, scopeId: ownerPrincipalId, readPermission: 'review', mutatePermission: 'approve',
    approvalBinding: { inputDigest: JSON.stringify(input), activation },
    computePlan: async () => ({ planHash: review.tool, details: { input, label: review.label, inChat: Boolean(review.onApproval) } }),
    resolveActorClassIdentity: async () => ownerPrincipalId,
    // Studio's dispatcher runs the tool after the gateway atomically redeems the review.
    executeMutation: async () => undefined,
  };
}
async function redeem(gateway: Pick<Parameters<typeof confirm>[0], 'deps' | 'principalId' | 'principalKind' | 'hooks'>, entry: PendingApprovalCard) {
  try {
    const token = await confirm({ ...gateway, planId: entry.planId, planHash: entry.planHash });
    await execute({ ...gateway, confirmationToken: token.confirmationToken });
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof PlanStaleError || error instanceof TokenExpiredError ||
      error instanceof TokenAlreadyRedeemedError || gateway.hooks.approvalBinding?.activation?.signal.aborted) throw missingApproval();
    throw error;
  }
}
async function waitForOwner(cards: CardStore, { entry, signal }: { entry: Approval; signal: AbortSignal }) {
  const pending = cards.list(owner).find(card => card.planId === entry.id);
  if (!pending || !details(pending).inChat) return false;
  const selection = select(entry.id);
  const decline = () => cards.dismiss(selection);
  signal.addEventListener('abort', decline, { once: true });
  try {
    if (signal.aborted) decline();
    const result = await cards.waitForReply(selection, { scheduler });
    return !signal.aborted && result.ok && result.reply;
  } finally {
    signal.removeEventListener('abort', decline);
  }
}
