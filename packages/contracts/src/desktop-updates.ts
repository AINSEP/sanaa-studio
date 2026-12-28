import { z } from 'zod';

export const desktopUpdateChannel = 'sanaa.desktop-updates';
export const desktopVersionChannel = 'sanaa:app-version';
export const desktopRestartChannel = 'sanaa:restart-for-update';

export const automaticUpdatesSetting = z.strictObject({ automaticUpdates: z.boolean() });
export const desktopUpdateRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('get') }),
  z.strictObject({ action: z.literal('check') }),
  automaticUpdatesSetting.extend({ action: z.literal('set') }),
]);
export type DesktopUpdateRequest = z.output<typeof desktopUpdateRequest>;
export const desktopUpdateStatus = automaticUpdatesSetting.extend({ ready: z.boolean() });
export const desktopUpdateOutcome = z.object({
  kind: z.enum(['unavailable', 'ready', 'up-to-date', 'downloading', 'available', 'error']),
  version: z.string().optional(),
  reason: z.string().optional(),
});
export type DesktopUpdateBridge = {
  getAppVersion(): Promise<string>;
  restartForUpdate(): Promise<void>;
};
