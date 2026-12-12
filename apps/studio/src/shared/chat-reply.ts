import { useCallback, useState } from 'react';
import { toolTurnCapMessageId, type ChatMessage } from '@jini-ai/chat/core';

export function replyState(messages: ChatMessage[]) {
  const last = messages.at(-1);
  if (last?.role !== 'assistant') return 'normal';
  if (last.runStatus === 'running') return hasPendingApproval(last) ? 'approval' : 'normal';
  if (last.runStatus !== 'succeeded') return 'normal';
  if (toolTurnCapMessageId({ messages })) return 'capped';
  const usage = last.events?.findLast(event => event.kind === 'usage');
  return usage?.stopReason === 'max_tool_turns' ? 'capped' : 'normal';
}

function hasPendingApproval(message: ChatMessage) {
  const pending = new Set<string>();
  for (const event of message.events ?? []) {
    if (event.kind === 'tool_use' && event.name === 'studio_approval') pending.add(event.id);
    if (event.kind === 'tool_result') pending.delete(event.toolUseId);
  }
  return pending.size > 0;
}

export function useReplyState(active?: { id: string }) {
  const id = active?.id;
  const [reply, setReply] = useState<{ id?: string; state: ReturnType<typeof replyState> }>();
  const onMessagesChange = useCallback((messages: ChatMessage[]) => {
    const state = replyState(messages);
    setReply(previous => previous?.id === id && previous?.state === state ? previous : { id, state });
  }, [id]);
  return { onMessagesChange, state: reply?.id === id ? reply?.state : undefined };
}
