import { randomUUID } from 'node:crypto';
import type { BrowserWindow, IpcMainEvent, MessageBoxOptions, WebContents } from 'electron';
import { desktopLeaveChannel, type DesktopLeaveRequest } from '@sanaa/contracts';
import { z } from 'zod';
import english from './en.json' with { type: 'json' };
import { editorLeave, type LeaveChoice, type LeaveIntent } from './editor-leave.js';
import { studioUrl } from './proxy.js';

const reply = z.object({ id: z.uuid(), value: z.union([z.boolean(), z.array(z.string().max(1024)).max(100)]) });
type Show = (window: BrowserWindow, options: MessageBoxOptions) => Promise<{ response: number }>;

function choices(intent: LeaveIntent, items: readonly string[] | undefined): readonly (readonly [LeaveChoice, string])[] {
  const reload = intent === 'reload';
  const discard = reload ? english['Reload without saving'] : english['Close without saving'];
  const save = reload ? english['Save and reload'] : english['Save and close'];
  return [...items?.length ? [['save', save] as const] : [], ['discard', discard], ['cancel', english.Cancel]];
}

async function choose(window: BrowserWindow, show: Show, { intent, items }: { intent: LeaveIntent; items: readonly string[] | undefined }) {
  if (window.isDestroyed()) return 'cancel';
  if (intent === 'update') return tellSaveBeforeUpdate({ window, show, items });
  const options = choices(intent, items);
  const cancelId = options.length - 1;
  // The question is a sheet on the window, so a hidden or minimised one would ask unseen.
  if (window.isMinimized()) window.restore();
  window.show();
  const { response } = await show(window, {
    type: 'warning', title: english['Sanaa Studio'], noLink: true, cancelId, defaultId: cancelId,
    message: items?.length ? english['You have unsaved work.'] : english['Studio could not check for unsaved work.'],
    detail: items?.join('\n'), buttons: options.map(([, label]) => label),
  });
  return options[response]?.[0] ?? 'cancel';
}

async function tellSaveBeforeUpdate({ window, show, items }: { window: BrowserWindow; show: Show; items: readonly string[] | undefined }) {
  await show(window, { type: 'warning', buttons: [english.OK],
    message: items?.length ? english['Save your work before restarting Studio.'] : english['Studio could not check for unsaved work.'] });
  return 'cancel' as const;
}

export function isStudioReply(event: Pick<IpcMainEvent, 'sender' | 'senderFrame'>, contents: WebContents) {
  const frame = event.senderFrame;
  return event.sender === contents && !!frame && frame === contents.mainFrame && !!studioUrl(frame.url);
}

function askRenderer(contents: WebContents, request: DesktopLeaveRequest, ms: number) {
  return new Promise<z.output<typeof reply>['value'] | undefined>(resolve => {
    if (contents.isDestroyed() || contents.isCrashed() || !studioUrl(contents.getURL())) return resolve(undefined);
    const id = randomUUID();
    const finish = (value?: z.output<typeof reply>['value']) => {
      clearTimeout(timer);
      contents.removeListener('ipc-message', hear);
      resolve(value);
    };
    const hear = (event: IpcMainEvent, channel: string, payload: unknown) => {
      if (channel !== desktopLeaveChannel || !isStudioReply(event, contents)) return;
      const result = reply.safeParse(payload);
      if (result.success && result.data.id === id) finish(result.data.value);
    };
    const timer = setTimeout(finish, ms);
    contents.on('ipc-message', hear);
    try { contents.send(desktopLeaveChannel, { id, request }); }
    catch { finish(); }
  });
}

export function guardEditorLeave(window: BrowserWindow, show: Show, { report, update }: {
  report(error: unknown): void; update(): void;
}) {
  const contents = window.webContents;
  let reloading = false;
  const decide = editorLeave({
    inspect: async () => {
      if (!contents.isDestroyed() && !contents.isCrashed() && !contents.getURL()) return [];
      const result = await askRenderer(contents, 'inspect', 2_000);
      return Array.isArray(result) ? result : undefined;
    },
    choose: (intent, items) => choose(window, show, { intent, items }),
    save: async () => {
      if (window.isDestroyed()) return false;
      return await askRenderer(contents, 'save', 60_000) === true;
    },
    saveFailed: async () => {
      if (!window.isDestroyed()) await show(window, { type: 'error', title: english['Sanaa Studio'],
        message: english['Studio could not save all of the unsaved work to the Library.'], buttons: [english.OK] });
    },
    leave: intent => {
      if (window.isDestroyed()) return;
      if (intent === 'update') update();
      if (intent !== 'reload') return window.destroy();
      // Electron cancels the original unload synchronously. Retry only after the owner authorizes it.
      reloading = true;
      void window.loadURL(contents.getURL()).catch(report).finally(() => { reloading = false; });
    },
  });
  const request = (intent: LeaveIntent) => { void decide(intent).catch(report); };
  window.on('close', event => { event.preventDefault(); request('close'); });
  contents.on('will-prevent-unload', event => {
    if (!reloading) return request('reload');
    reloading = false;
    event.preventDefault();
  });
  return { close: () => request('close'), update: () => request('update') };
}
