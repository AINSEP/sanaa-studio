import { DEFAULT_APPROVAL_CARDS } from '@jini-ai/core/settings';
import { createAgentPermissionApprovals } from '@jini-ai/mcp/federation/approvals';
import type { CliApprovalAnswer, ConfirmCliAction } from '@sanaa/contracts';

/** What the agent is told when a card ends without an approval. Only the first is the owner saying no. */
const refusals: Record<Extract<CliApprovalAnswer, { confirmed: false }>['reason'], string> = {
  declined: 'The owner declined the action.',
  expired: 'Nobody answered the approval card before it expired. The owner did not refuse.',
  abandoned: 'The approval card was withdrawn before anyone answered it. The owner did not refuse.',
};

/** Studio asks for deletes. Jini's other categories stay off. */
const deletesOnly = { ...Object.fromEntries(Object.keys(DEFAULT_APPROVAL_CARDS).map(key => [key, false])), deletion: true } as typeof DEFAULT_APPROVAL_CARDS;

/**
 * Jini's delete cards for the CLI's own deletes and the owner's MCP tools, shown by Studio. `askFor` finds the chat turn
 * of an executor run; a run without one is refused.
 */
export function deleteApprovals(askFor: (runId: string) => ConfirmCliAction) {
  return createAgentPermissionApprovals<{ principal: { id: string }; run: { id: string }; signal: AbortSignal }, null>({
    surfaceExchanges: null,
    contextFor: ({ runId, signal }) => ({ principal: { id: 'owner' }, run: { id: runId }, signal }),
    humanConfirm: { async ask({ context, spec }) {
      const { title, warning, details } = spec;
      const answer = await askFor(context.run.id)({ title, warning, details: details.map(({ label, value }) => ({ label, value })) }, context.signal);
      if (answer.confirmed) return { confirmed: true };
      return { confirmed: false, result: { message: refusals[answer.reason], ...(answer.reason === 'expired' ? { expired: true } : {}) } };
    } },
  }, { readApprovalCards: () => deletesOnly });
}
