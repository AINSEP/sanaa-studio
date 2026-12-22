import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { createNativeFolderPicker, type NativeFolderPicker } from '@jini-ai/cms/fs-files/native-folder-picker';
import type { ChatFolders } from '@sanaa/chat';
import { Refusal } from '@sanaa/contracts';

export type FolderPicker = NativeFolderPicker;

const runFile = promisify(execFile);
/** What a desktop dialog needs to find the screen, its theme and the home folder. Credentials never reach it. */
const dialogVariables = /^(?:DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_\w+|HOME|USER|LANG|LC_\w+|PATH|Path|TMPDIR|TEMP|TMP|SystemRoot|windir|USERPROFILE|APPDATA|LOCALAPPDATA)$/;
export const dialogEnvironment = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter(([name]) => dialogVariables.test(name)));

const nativePicker = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => createNativeFolderPicker({ platform, env }, {
  execFile: (file, args, options) => runFile(file, [...args], { ...options, env: dialogEnvironment(env) }),
});

/** Jini's native folder chooser behind Studio's port, with why it is missing and one dialog at a time. */
export function createChatFolders({ platform, env, picker = nativePicker(platform, env) }: {
  platform: NodeJS.Platform; env: NodeJS.ProcessEnv; picker?: FolderPicker;
}): ChatFolders {
  const reason = platform === 'linux' ? 'No folder chooser on this computer. Install zenity or kdialog and run Studio in a desktop session.'
    : 'No folder chooser on this computer.';
  let open = false;
  return {
    status: () => picker.available ? { available: true } : { available: false, reason },
    async pick() {
      if (!picker.available) throw new Refusal('unavailable', reason);
      if (open) throw new Refusal('busy', 'A folder chooser is already open.');
      open = true;
      try { return await picker.pick(); }
      finally { open = false; }
    },
    async exists(directory) { return (await stat(directory).catch(() => undefined))?.isDirectory() ?? false; },
  };
}
