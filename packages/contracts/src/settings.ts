import { z } from 'zod';

export const localAccessMode = z.enum(['open', 'locked']);
export type LocalAccessMode = z.output<typeof localAccessMode>;
export const localAccessSetting = z.strictObject({ localAccess: localAccessMode });

/**
 * The owner's Studio settings. Each key is stored on its own; a key with no stored value uses its default here.
 * Local access has its own tools so changes go through the access approval flow.
 */
export const studioSettings = z.strictObject({
  /** Keep GPS and other location metadata in images that modules file into the Library. Off by default. */
  keepLocation: z.boolean(),
  /** Remove private metadata from new module outputs where supported. */
  stripMetadata: z.boolean(),
  /**
   * Chats use the owner's personal Claude and Codex setup: their MCP servers, skills, settings and memory.
   * On by default (owner decision 2026-12-20). Off launches the CLIs with an app-only configuration.
   */
  personalCliTools: z.boolean(),
  /** Keep an agent available between messages where the CLI supports live chat. */
  alwaysOn: z.boolean(),
  /** Stop the active reply when the owner closes the narrow assistant overlay. */
  stopOnExit: z.boolean(),
  localAccess: localAccessMode,
});
export type StudioSettings = z.output<typeof studioSettings>;
export const settingsDefaults: StudioSettings = {
  keepLocation: false, stripMetadata: true, personalCliTools: true, alwaysOn: true, stopOnExit: false, localAccess: 'open',
};
/** A change to some settings. Unknown keys are refused, so a typo or a stale client fails instead of storing junk. */
export const settingsPatch = z.strictObject({
  keepLocation: z.boolean().optional(), stripMetadata: z.boolean().optional(), personalCliTools: z.boolean().optional(),
  alwaysOn: z.boolean().optional(), stopOnExit: z.boolean().optional(),
});
export type SettingsPatch = z.output<typeof settingsPatch>;

export const localAccessStatus = localAccessSetting.extend({ canManage: z.boolean() });
export type LocalAccessStatus = z.output<typeof localAccessStatus>;
export const mcpCredential = z.object({ token: z.string() });
export type McpCredential = z.output<typeof mcpCredential>;
