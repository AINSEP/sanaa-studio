import { automaticUpdatesSetting, defineTool, desktopUpdateOutcome, desktopUpdateStatus, empty, type DesktopUpdateRequest } from '@sanaa/contracts';

export type DesktopUpdateCall = (request: DesktopUpdateRequest) => Promise<unknown>;

export function desktopUpdateTools(call: DesktopUpdateCall) {
  return [
    defineTool({ id: 'settings.desktop_updates.get', risk: 'read', input: empty, example: {},
      description: 'Read whether automatic updates are enabled on this Studio desktop installation. Also reports if a downloaded update is ready.',
      run: async () => desktopUpdateStatus.parse(await call({ action: 'get' })) }),
    defineTool({ id: 'settings.desktop_updates.set', risk: 'write', input: automaticUpdatesSetting, example: { automaticUpdates: false },
      description: 'Save the automaticUpdates boolean for this Studio desktop installation. Turning it on allows checks and downloads in the background. Restarting always requires the user.',
      run: async input => desktopUpdateStatus.parse(await call({ action: 'set', ...input })) }),
    defineTool({ id: 'settings.desktop_updates.check', risk: 'read', input: empty, example: {},
      description: 'Check for a Studio desktop update. Reports unavailable, up-to-date, available, downloading, ready, or error. When automatic updates are enabled, a found update can download. This tool does not restart Studio.',
      run: async () => desktopUpdateOutcome.parse(await call({ action: 'check' })) }),
  ];
}
