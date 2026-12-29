import { DEFAULT_APPROVAL_CARDS } from '@jini-ai/core/settings';
import { createAgentPermissionApprovals } from '@jini-ai/mcp/federation/approvals';
import type { CliApprovalAnswer, ConfirmCliAction } from '@sanaa/contracts';

/** What the agent is told when a card ends without an approval. Only the first is the owner saying no. */
const refusals: Record<Extract<CliApprovalAnswer, { confirmed: false }>['reason'], string> = {
  declined: 'The owner declined the action.',
  expired: 'Nobody answered the approval card before it expired. The owner did not refuse.',
  abandoned: 'The approval card was withdrawn before anyone answered it. The owner did not refuse.',
};

/**
 * Studio asks before deletes and spending. Jini's "send or post" switch stays off: it matches on tool names, so it
 * also asks about drafts, read marks and comment moderation, which get no card.
 */
const approvalSettings = { ...DEFAULT_APPROVAL_CARDS, access: false, outbound: false };

/**
 * Jini's approval cards for native deletes and the owner's MCP tools. `askFor` finds the chat turn
 * of an executor run; a run without one is refused.
 */
export function cliApprovals(askFor: (runId: string) => ConfirmCliAction) {
  return createAgentPermissionApprovals<{ principal: { id: string }; run: { id: string }; signal: AbortSignal }, null>({
    surfaceExchanges: null,
    contextFor: ({ runId, signal }) => ({ principal: { id: 'owner' }, run: { id: runId }, signal }),
    humanConfirm: { async ask({ context, spec }) {
      const { title, warning, details, toolId } = spec;
      const answer = await askFor(context.run.id)({
        title, warning, details: details.map(({ label, value }) => ({ label, value })),
        ...(toolId === 'native__delete' ? {} : { personalTool: true }),
      }, context.signal);
      if (answer.confirmed) return { confirmed: true };
      return { confirmed: false, result: { message: refusals[answer.reason], ...(answer.reason === 'expired' ? { expired: true } : {}) } };
    } },
  }, { readApprovalCards: () => approvalSettings });
}
