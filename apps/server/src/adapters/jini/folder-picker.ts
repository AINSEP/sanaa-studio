import { stat } from 'node:fs/promises';
import { createNativeFolderPicker, type NativeFolderPicker } from '@jini-ai/cms/fs-files/native-folder-picker';
import { ProgramRefusal, runProgram } from '@jini-ai/platform/process';
import type { ChatFolders } from '@sanaa/chat';
import { Refusal } from '@sanaa/contracts';

export type FolderPicker = NativeFolderPicker;

/** What a desktop dialog needs to find the screen, its theme and the home folder. Credentials never reach it. */
const dialogVariables = /^(?:DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_\w+|HOME|USER|LANG|LC_\w+|PATH|Path|TMPDIR|TEMP|TMP|SystemRoot|windir|USERPROFILE|APPDATA|LOCALAPPDATA)$/;
export const dialogEnvironment = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env)
  .flatMap(([name, value]) => value !== undefined && dialogVariables.test(name) ? [[name, value]] : [])) as Record<string, string>;

type RunChooser = NonNullable<NonNullable<Parameters<typeof createNativeFolderPicker>[1]>['execFile']>;

/** Runs a chooser with Jini's bounded runner, and reports failures the way Jini's picker reads them. */
export function chooserRunner(env: NodeJS.ProcessEnv): RunChooser {
  return async (command, args, { timeout, maxBuffer }) => {
    const label = 'folder chooser';
    const run = runProgram({ command, args, timeout, maxStdout: maxBuffer, label, signal: new AbortController().signal,
      env: dialogEnvironment(env), messages: { timeout: label, overflow: label, refused: label } });
    try { return { stdout: await run, stderr: '' }; }
    catch (error) {
      const stderr = run.stderr ?? '';
      // The runner does not give the exit code. Every chooser exits 1 on Cancel; one that cannot draw says so instead.
      const code = /cannot open display|unable to init/i.test(stderr) ? 2 : 1;
      throw Object.assign(new Error('The folder chooser stopped.', { cause: error }),
        error instanceof ProgramRefusal ? { code, stderr, killed: error.reason === 'timeout' } : { stderr });
    }
  };
}

const nativePicker = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => createNativeFolderPicker({ platform, env }, { execFile: chooserRunner(env) });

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
