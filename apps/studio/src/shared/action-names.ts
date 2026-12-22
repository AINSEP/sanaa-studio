/** Ids whose words read badly in verb-first order. */
const named: Readonly<Record<string, string>> = {
  'chat.send': 'Send chat message', 'chat.stop': 'Stop chat reply', 'chat.approval.respond': 'Answer approval request',
  'chat.provider.select': 'Switch CLI provider', 'project.history.step': 'Undo or redo project change',
};

/** A readable name for a tool id: the last part is the action, so it goes first. */
export function actionName(tool: string, t: (key: string) => string) {
  if (Object.hasOwn(named, tool)) return t(named[tool]!);
  const parts = tool.split('.');
  const words = [parts.pop()!, ...parts].join(' ').replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function activityTime(occurred: number) {
  return new Date(occurred).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
