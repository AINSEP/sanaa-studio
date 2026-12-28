import { z } from 'zod';

export const localAccessMode = z.enum(['open', 'locked']);
export type LocalAccessMode = z.output<typeof localAccessMode>;
export const localAccessSetting = z.strictObject({ localAccess: localAccessMode });

/**
 * Which of a chat CLI's own abilities a chat with Full CLI access may use. Personal MCP servers and personal
 * settings are not here: the personalCliTools setting below owns them.
 */
export const cliCapabilities = z.strictObject({
  shell: z.boolean(), fileWrite: z.boolean(), web: z.boolean(), subagents: z.boolean(), workflows: z.boolean(),
  /** Give the CLI the environment of the owner's login shell, credential-named variables excluded. */
  loginEnvironment: z.boolean(),
});
export type CliCapabilities = z.output<typeof cliCapabilities>;

/**
 * The owner's Studio settings. Each key is stored on its own; a key with no stored value uses its default here.
 * Local access has its own tools so changes go through the access approval flow.
 */
export const studioSettings = z.strictObject({
  /**
   * When Studio turns light or dark, an open TextureCraft, MaterialCraft or DesignCraft saves its project, reloads and
   * reopens it. Off by default: a reload clears the editor's undo history.
   */
  reloadEditorsOnTheme: z.boolean(),
  /** Keep GPS and other location metadata in images that modules file into the Library. Off by default. */
  keepLocation: z.boolean(),
  /** Remove private metadata from new module outputs where supported. */
  stripMetadata: z.boolean(),
  /**
   * Chats use the owner's personal Claude and Codex setup: their MCP servers, skills, settings and memory.
   * On by default (owner decision 2026-12-20). Off launches the CLIs with an app-only configuration.
   */
  personalCliTools: z.boolean(),
  /**
   * Chats launch the CLI with its own shell, files, web, subagents and workflows, not only Studio's MCP tools.
   * On by default (owner decision 2026-12-23).
   */
  fullCliAccess: z.boolean(),
  /** The abilities Full CLI access covers, each on by default. */
  cliCapabilities,
  /** Keep an agent available between messages where the CLI supports live chat. */
  alwaysOn: z.boolean(),
  /** Stop the active reply when the owner closes the narrow assistant overlay. */
  stopOnExit: z.boolean(),
  /** Compact old finished transcripts when Studio next starts. */
  historyCompaction: z.boolean(),
  localAccess: localAccessMode,
});
export type StudioSettings = z.output<typeof studioSettings>;
export const settingsDefaults: StudioSettings = {
  keepLocation: false, stripMetadata: true, personalCliTools: true, alwaysOn: true, stopOnExit: false, historyCompaction: true, localAccess: 'open',
  fullCliAccess: true,
  reloadEditorsOnTheme: false,
  cliCapabilities: { shell: true, fileWrite: true, web: true, subagents: true, workflows: true, loginEnvironment: true },
};
/** A change to some settings. Unknown keys are refused, so a typo or a stale client fails instead of storing junk. */
export const settingsPatch = z.strictObject({
  keepLocation: z.boolean().optional(), stripMetadata: z.boolean().optional(), personalCliTools: z.boolean().optional(),
  alwaysOn: z.boolean().optional(), stopOnExit: z.boolean().optional(), fullCliAccess: z.boolean().optional(),
  historyCompaction: z.boolean().optional(),
  reloadEditorsOnTheme: z.boolean().optional(),
  /** Always the whole object: a saved value replaces every switch. */
  cliCapabilities: cliCapabilities.optional(),
});
export type SettingsPatch = z.output<typeof settingsPatch>;

export const localAccessStatus = localAccessSetting.extend({ canManage: z.boolean() });
export type LocalAccessStatus = z.output<typeof localAccessStatus>;
export const mcpCredential = z.object({ token: z.string() });
export type McpCredential = z.output<typeof mcpCredential>;
