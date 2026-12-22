import { claimSingleInstanceLock } from '@jini-ai/desktop-host';

type FocusableWindow = { isMinimized(): boolean; restore(): void; show(): void; focus(): void };
type InstanceApp = {
  requestSingleInstanceLock(): boolean;
  quit(): void;
  on(event: 'second-instance', listener: () => void): unknown;
};

/** Opening Studio again shows the running window; without this the second launch just exits. */
export function claimStudio(app: InstanceApp, mainWindow: () => FocusableWindow | undefined) {
  return claimSingleInstanceLock({
    app: {
      requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
      quit: () => app.quit(),
      onSecondInstance: ({ listener }) => { app.on('second-instance', listener); },
    },
    onSecondInstance: () => {
      const window = mainWindow();
      if (window?.isMinimized()) window.restore();
      window?.show();
      window?.focus();
    },
  });
}
