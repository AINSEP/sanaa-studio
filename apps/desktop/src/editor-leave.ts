export type LeaveIntent = 'close' | 'reload' | 'update';
export type LeaveChoice = 'save' | 'discard' | 'cancel';
type LeavePorts = {
  inspect(): Promise<readonly string[] | undefined>;
  choose(intent: LeaveIntent, items: readonly string[] | undefined): Promise<LeaveChoice>;
  save(): Promise<boolean>;
  saveFailed(): Promise<void>;
  leave(intent: LeaveIntent): void;
};

/** Closing the window and quitting share a decision. The server is still available throughout it. */
export function editorLeave(ports: LeavePorts) {
  let pending: Promise<void> | undefined;
  const decide = async (intent: LeaveIntent) => {
    const items = await ports.inspect();
    if (intent === 'update') return updateWhenSaved(ports, items);
    const choice = items?.length === 0 && intent === 'close' ? 'discard' : await ports.choose(intent, items);
    if (choice === 'cancel') return;
    if (choice === 'save' && !await ports.save()) return ports.saveFailed();
    ports.leave(intent);
  };
  return (intent: LeaveIntent) => {
    pending ??= decide(intent).finally(() => { pending = undefined; });
    return pending;
  };
}

async function updateWhenSaved(ports: LeavePorts, items: readonly string[] | undefined) {
  if (items?.length === 0) ports.leave('update');
  else await ports.choose('update', items);
}
