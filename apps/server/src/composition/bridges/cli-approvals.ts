import type { ChatProvider } from '@sanaa/chat';
import type { ChatEvent, CliApprovalRequest, ConfirmCliAction } from '@sanaa/contracts';
import type { Approval, createApprovals } from '../../approvals.js';

type Approvals = ReturnType<typeof createApprovals>;
/** The longest card title the chat reads. */
const titleLength = 160;

/** Gives every run a way to show the owner a card when its CLI asks for approval. */
export function withCliCards(provider: ChatProvider, approvals: Approvals): ChatProvider {
  return { ...provider, run: input => provider.run({ ...input, confirm: chatCard(approvals, input.emit) }) };
}

/** The same card, store and answer route a Studio tool's approval uses in this chat. */
function chatCard(approvals: Approvals, emit: (event: ChatEvent) => void): ConfirmCliAction {
  return async (request, signal) => {
    if (signal.aborted) return { confirmed: false, reason: 'abandoned' };
    let entry: Approval | undefined;
    // These IDs identify review cards. The CLI waits for the answer and runs the approved action itself.
    const tool = request.personalTool ? 'cli.personal_tool' : 'cli.delete';
    const review = { caller: 'agent' as const, risk: 'irreversible' as const, tool, label: request.title.slice(0, titleLength), input: cardInput(request) };
    await approvals.decide({ ...review, onApproval: card => { entry = card; } }).catch(error => { if (!entry) throw error; });
    if (!entry) throw new Error('The CLI approval card was not created.');
    emit({ kind: 'tool_use', name: 'studio_approval', id: entry.id, input: entry });
    const answer = await approvals.wait(entry, signal);
    // Redeeming spends the approval, so it cannot be used twice.
    if (answer.confirmed) await approvals.decide({ ...review, caller: 'owner', approval: entry.id });
    emit({ kind: 'tool_result', toolUseId: entry.id, content: answer.confirmed ? 'Approved.' : 'Not approved.', isError: !answer.confirmed });
    return answer;
  };
}

/** The details Jini supplied for this action, followed by its warning. */
function cardInput({ details, warning, personalTool }: CliApprovalRequest) {
  return { [personalTool ? 'details' : 'delete']: details.map(({ label, value }) => ({ [label]: value })), warning };
}
