import { z } from 'zod';

/**
 * The owner's Studio settings. Each key is stored on its own; a key with no stored value uses its default here.
 * Only the owner reads or changes them: the tools that do are owner-only, and no agent tool takes them as input.
 */
export const studioSettings = z.strictObject({
  /** Keep GPS and other location metadata in images that modules file into the Library. Off by default. */
  keepLocation: z.boolean(),
  /** Remove private metadata from new module outputs where supported. */
  stripMetadata: z.boolean(),
});
export type StudioSettings = z.output<typeof studioSettings>;
export const settingsDefaults: StudioSettings = { keepLocation: false, stripMetadata: true };
/** A change to some settings. Unknown keys are refused, so a typo or a stale client fails instead of storing junk. */
export const settingsPatch = z.strictObject({ keepLocation: z.boolean().optional(), stripMetadata: z.boolean().optional() });
export type SettingsPatch = z.output<typeof settingsPatch>;
