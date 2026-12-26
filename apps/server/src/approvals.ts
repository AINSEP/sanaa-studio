import { randomUUID } from 'node:crypto';
import { APPROVAL_SELF_RESPONSE, type ApprovalAnswer } from '@jini-ai/core';
import {
  confirm, createApprovalScopes, createPendingApprovalStore, execute, ForbiddenError, InMemoryTokenStore, plan,
  PlanStaleError, TokenAlreadyRedeemedError, TokenExpiredError, type ApprovalActivation, type GatewayDeps, type GatedMutationHooks, type PendingApprovalCard,
} from '@jini-ai/core/gated-mutations';
import { Refusal, json, type ApprovalSentence, type ApprovalSubject, type Invocation, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** `label` is an English catalog key that names the action on the owner's approval card. */
export type Approval = { id: string; tool: string; label?: string; subject?: ApprovalSentence; input: z.output<typeof json>; expiresAt: number };
type Review = { caller: Invocation['caller']; risk: Risk; always?: boolean; tool: string; label?: string; input: unknown; approval?: string; activation?: string;
  subject?(): Promise<ApprovalSubject | undefined>; onApproval?(entry: Approval): void };
type Details = { input: Approval['input']; label?: string; subject?: ApprovalSentence; inChat: boolean };
type Reply = { id: string; approve: boolean };
type Unconfirmed = Extract<ApprovalAnswer, { confirmed: false }>['reason'];
type Wait = { entry: Approval; signal: AbortSignal };
type CardStore = ReturnType<typeof createPendingApprovalStore<boolean>>;
type Approvals = {
  /** Only the owner's reading carries each card's sentence. */
  list(reader?: Invocation['caller']): Approval[];
  decide(review: Review): Promise<void>;
  respond(input: Reply, caller?: Invocation['caller']): Promise<{ accepted: true }>;
  revoke(activation: string): void;
  /** Jini's answer, so a "no" from the owner never reads like a card that nobody answered. */
  wait(entry: Approval, signal: AbortSignal): Promise<ApprovalAnswer>;
};

const ownerPrincipalId = 'studio-owner';
const owner = { ownerPrincipalId };
const ids = { newId: randomUUID };
const scope = (pluginId: string) => ({ workspaceId: ownerPrincipalId, pluginId });
const select = (planId: string) => ({ planId, ownerPrincipalId });
// Jini expires a card on its store's clock and has no option to keep an answered one. A copy held on a clock that never
// advances keeps an approved card usable while its re-dispatch waits behind other writes.
const frozenClock = { nowMs: () => 0 };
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
  const { input, label, subject } = details(entry);
  return { id: entry.planId, tool: entry.domain, ...(label ? { label } : {}), ...(subject ? { subject } : {}), input,
    expiresAt: Date.parse(entry.expiresAt) };
}

/** An agent reads which calls are waiting. The sentence, with the owner's record names, stays on the owner's cards. */
function withoutSubject({ subject: _owners, ...entry }: Approval): Approval {
  return entry;
}

/** The tool's sentence for this call. A tool without one, or one that fails, leaves the card with its label and input. */
async function cardSentence(review: Review): Promise<ApprovalSentence | undefined> {
  const subject = await review.subject?.().catch(() => undefined);
  if (!subject) return undefined;
  const { sentence, values, covers } = subject;
  const covered = Object.keys(json.parse(review.input) as object).every(key => covers.includes(key));
  // A thing with no name cannot be recognised from the sentence, so its input starts open too.
  const named = Object.values(values).flat().every(value => typeof value === 'number' || value.trim() !== '');
  return { sentence, values, complete: covered && named };
}

/** Every card has an expiring listing and a held copy; only the owner's approval makes the held copy count. */
function createCardBook(clock: GatewayDeps['clock'], options: { humanOnly: boolean }) {
  const cards = createPendingApprovalStore<boolean>({ clock }, options);
  const held = createPendingApprovalStore<boolean>({ clock: frozenClock });
  const approved = new Set<string>();
  /** Chat cards the owner declined, kept until their wait reads the answer: the card itself is already gone. */
  const declined = new Set<string>();
  const discard = (id: string) => {
    cards.dismiss(select(id));
    held.dismiss(select(id));
    approved.delete(id);
  };
  const list = () => {
    const pending = cards.list(owner);
    const live = new Set(pending.map(entry => entry.planId));
    for (const { planId } of held.list(owner)) if (!live.has(planId) && !approved.has(planId)) held.dismiss(select(planId));
    return pending;
  };
  const issued: NonNullable<GatewayDeps['issuedApprovals']> = { ...cards, async save(entry, context) {
    // Chat cards are hidden from Studio, so each kind has its own limit and neither can fill the other's.
    const inChat = (context?.details as Details | undefined)?.inChat === true;
    const sameKind = cards.list(owner).filter(pending => details(pending).inChat === inChat);
    if (sameKind.length >= 20) throw new Refusal('busy', 'Review pending approvals before requesting more.');
    await cards.save(entry, context);
    await held.save(entry, context);
  } };
  /** The card a re-dispatch redeems, with the store and clock that redeem it. */
  const find = (id: string) => {
    const source = approved.has(id) ? { clock: frozenClock, store: held } : { clock, store: issued };
    const entries = approved.has(id) ? held.list(owner) : list();
    return { ...source, entry: entries.find(entry => entry.planId === id) };
  };
  return { cards, approved, declined, discard, list, find, issued };
}
type CardBook = ReturnType<typeof createCardBook>;

/** The gateway owns issuance, exact binding and one-time redemption. Studio owns the review policy. */
export function createApprovals(now: () => number, options: { agentSelfApproval?: boolean } = {}): Approvals {
  const agentSelfApproval = options.agentSelfApproval === true;
  const clock = { nowMs: now };
  // humanOnly: only the owner's authenticated reply path may answer a card, unless the test switch allows agent replies.
  const book = createCardBook(clock, { humanOnly: !agentSelfApproval });
  const { approved } = book;
  const activations = createApprovalScopes({ ids });
  const reply = (input: Reply, caller: Invocation['caller']) => {
    const pending = book.list().find(entry => entry.planId === input.id);
    answerCard(book.cards, { input, caller });
    if (input.approve) return void approved.add(input.id);
    if (pending && details(pending).inChat) book.declined.add(input.id);
    book.discard(input.id);
  };
  const gateway = (review: Review, source: Parameters<typeof gatewayDeps>[0], subject?: ApprovalSentence) => {
    const activation = review.activation === undefined ? undefined : activations.activate(scope(review.activation));
    const hooks = reviewHooks(review, { activation, subject });
    return { deps: gatewayDeps(source), principalId: ownerPrincipalId, principalKind: 'user' as const, hooks };
  };
  const request = async (review: Review) => {
    // Named once, as the card is made. Redeeming reads nothing, so a record that is gone by then changes no answer.
    const subject = await cardSentence(review);
    const issued = await plan(gateway(review, { clock, store: book.issued }, subject));
    const entry = book.list().find(entry => entry.planId === issued.planId);
    if (!entry) throw missingApproval();
    review.onApproval?.(card(entry));
    throw new Refusal('approval_required', 'Ask the owner to review approval ' + issued.planId + ' in Studio.');
  };
  return {
    list: (reader = 'owner') => {
      const pending = book.list().filter(entry => !details(entry).inChat).map(card);
      return reader === 'owner' ? pending : pending.map(withoutSubject);
    },
    async decide(review) {
      if (review.approval) {
        const { entry, ...source } = book.find(review.approval);
        if (!canConfirm(entry, { review, agentSelfApproval, approved })) throw missingApproval();
        await redeem(gateway(review, source), entry);
        book.discard(entry.planId);
      } else if (needsApproval(review)) await request(review);
    },
    async respond(input, caller = 'owner') {
      reply(input, caller);
      return { accepted: true };
    },
    revoke(activation) { activations.revoke(scope(activation)); book.list(); },
    wait(entry, signal) { return waitForOwner(book, { entry, signal, now }); },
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

function gatewayDeps({ clock, store }: { clock: GatewayDeps['clock']; store: NonNullable<GatewayDeps['issuedApprovals']> }): GatewayDeps {
  return {
    clock, idGen: ids, generateToken: randomUUID, ttlSeconds: 120, tokens: new InMemoryTokenStore({}),
    authorize: async () => ({ allowed: true, reason: 'studio-dispatch' }),
    issuedApprovals: store,
  };
}

function canConfirm(entry: PendingApprovalCard | undefined, { review, agentSelfApproval, approved }: {
  review: Review; agentSelfApproval: boolean; approved: ReadonlySet<string>;
}): entry is PendingApprovalCard {
  return !!entry && (review.caller === 'owner' || agentSelfApproval) && (!details(entry).inChat || approved.has(entry.planId));
}
function reviewHooks(review: Review, { activation, subject }: { activation?: ApprovalActivation; subject?: ApprovalSentence }): GatedMutationHooks<Details, void> {
  const input = json.parse(review.input);
  return {
    domain: review.tool, scopeId: ownerPrincipalId, readPermission: 'review', mutatePermission: 'approve',
    approvalBinding: { inputDigest: JSON.stringify(input), activation },
    computePlan: async () => ({ planHash: review.tool, details: { input, label: review.label, subject, inChat: Boolean(review.onApproval) } }),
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
const unconfirmed = (reason: Unconfirmed): ApprovalAnswer => ({ confirmed: false, reason });

/** The card left before the wait began: the owner declined it, its time ran out, or it was withdrawn. */
function missedCard({ declined }: CardBook, { entry, now }: { entry: Approval; now: number }) {
  if (declined.delete(entry.id)) return unconfirmed('declined');
  return unconfirmed(now > entry.expiresAt ? 'expired' : 'abandoned');
}

async function waitForOwner(book: CardBook, { entry, signal, now }: Wait & { now(): number }): Promise<ApprovalAnswer> {
  const { entry: pending } = book.find(entry.id);
  if (!pending || !details(pending).inChat) return missedCard(book, { entry, now: now() });
  // An approval recorded before the wait began stands, whatever the deadline says now.
  if (book.approved.has(entry.id) && !signal.aborted) return { confirmed: true };
  const result = await replyUnlessStopped(book, { entry, signal });
  book.declined.delete(entry.id);
  if (result.ok && !result.reply) return unconfirmed('declined');
  if (signal.aborted) return unconfirmed('abandoned');
  if (result.ok) return { confirmed: true };
  return unconfirmed(result.code === 'APPROVAL_CARD_EXPIRED' ? 'expired' : 'abandoned');
}

/** Stopping the run drops its card, which ends the wait. */
async function replyUnlessStopped({ cards, discard }: CardBook, { entry, signal }: Wait) {
  const withdraw = () => discard(entry.id);
  signal.addEventListener('abort', withdraw, { once: true });
  try {
    if (signal.aborted) withdraw();
    return await cards.waitForReply(select(entry.id), { scheduler });
  } finally {
    signal.removeEventListener('abort', withdraw);
  }
}
