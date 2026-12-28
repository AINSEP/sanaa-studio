import { ReleaseBlocked, type ReleaseBlock } from '@sanaa/contracts';

/*
 * The order in which an open editor may be reloaded, so that no work is lost: nothing is thrown away until the Library
 * has the project and the editor's driver has checked that nothing else in its page would go with it.
 */

/** `other-tab`, `no-settings`: a reload could not change the mode here. `no-answer`: most often an open dialog. */
export type ReloadBlock = ReleaseBlock | 'other-tab' | 'no-settings' | 'save-failed' | 'no-answer';

export type ReloadSteps = {
  settingsBlock(): Promise<'other-tab' | 'no-settings' | undefined>;
  /** Nothing has been done in the editor since its page loaded, so it holds nothing to keep. */
  untouched(): boolean;
  /** Save the open project to the Library. Gives the new item once the Library has it. */
  save(): Promise<string | undefined>;
  release(): Promise<void>;
  reload(): Promise<void>;
  reopen(assetId: string): Promise<boolean>;
};

/** `unopened`: the Library item holding the project the reloaded editor did not open. */
export type ReloadOutcome = { reloaded: false; block: ReloadBlock } | { reloaded: true; unopened?: string };

export async function reloadEditor(steps: ReloadSteps): Promise<ReloadOutcome> {
  const stay = (block: ReloadBlock): ReloadOutcome => ({ reloaded: false, block });
  const settings = await steps.settingsBlock();
  if (settings) return stay(settings);
  if (steps.untouched()) {
    await steps.reload();
    return { reloaded: true };
  }
  const assetId = await steps.save().catch(() => undefined);
  if (assetId === undefined) return stay('save-failed');
  try { await steps.release(); }
  catch (error) { return stay(error instanceof ReleaseBlocked ? error.block : 'no-answer'); }
  await steps.reload();
  return await steps.reopen(assetId).catch(() => false) ? { reloaded: true } : { reloaded: true, unopened: assetId };
}
