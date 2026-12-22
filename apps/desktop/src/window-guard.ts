import { installAppWindowNavigationPolicy } from '@jini-ai/desktop-host/electron/navigation-policy';
import type { WebContents } from 'electron';
import { studioOrigin } from './proxy.js';

/** Studio pages stay in the window; web links open in the default browser; nothing else loads. */
export function guardWindow(contents: WebContents, openExternal: (url: string) => void) {
  installAppWindowNavigationPolicy({ contents, appOrigin: studioOrigin, trustedCustomSchemeOrigin: studioOrigin,
    openExternal: ({ url }) => openExternal(url) });
  contents.on('will-attach-webview', event => event.preventDefault());
}
