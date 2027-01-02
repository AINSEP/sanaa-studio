import { useEffect, useRef, useState } from 'react';
import { createFrontendSessionBridge } from '@jini-ai/chat/browser/frontend-session-bridge';
import {
  editorCapability, editorRequest, type CraftEditorPage, type EditorDocument, type EditorDocumentEvents, type EditorDocumentPort,
} from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import type { StudioApi } from '../shared/api.js';
import { studioTabId } from '../shared/studio-tab.js';
import { createReporter, editorClaims, frameEditor } from './claims.js';
import { desktopWork, frameGuardsLeaving } from './desktop-leave.js';
import { useEditorTheme } from './theme.js';
import { createUnsavedGuard, type UnsavedGuard } from './unsaved.js';

/**
 * Let server tools reach the document open in this frame, over a Jini frontend session. The newest page wins, so a page
 * reports itself again when the owner returns to it or its session reconnects. Returns whether the editor still has
 * nothing to show.
 */
export function useEditorSession(site: CraftEditorPage, element: HTMLIFrameElement | null, { api, label, load, save, exported, panel, opened, touch }: {
  api: StudioApi; label: string; load: EditorDocuments['driver'] | undefined; save(): Promise<boolean>; exported(file: EditorDocument): void;
  panel?: NonNullable<EditorDocumentEvents['panel']>;
  /** Told the frame's document port once its editor is ready, and nothing once that frame is gone. */
  opened?(port: EditorDocumentPort | undefined): void;
  /** Told when Studio puts something into the editor. */
  touch?(): void;
}) {
  const { moduleId, version } = site;
  const told = useRef({ opened, touch });
  told.current = { opened, touch };
  const saving = useRef(save);
  saving.current = save;
  const exporting = useRef(exported);
  exporting.current = exported;
  const placing = useRef(panel);
  placing.current = panel;
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState<EditorDocumentPort>();
  useEditorTheme(ready);
  useEffect(() => { told.current.opened?.(ready); }, [ready]);
  useEffect(() => {
    if (!element) return;
    const unsaved = createUnsavedGuard(window);
    const guardsLeaving = () => frameGuardsLeaving(element);
    // Loaded with the frame: a driver that listens to its editor must be there before the editor reports itself.
    const port = load?.().then(create => create(element));
    const unwatch = desktopWork.watch({ label, names: unsaved.names, save: () => saving.current(), guardsLeaving,
      others: async () => await (await port)?.others?.() ?? false });
    if (!port) return unwatch;
    let current = true;
    // A driver that fails to load has nothing to wait for.
    const shown = () => { if (current) setLoading(false); };
    const loaded = port.then(document_ => document_.loaded?.()).then(result => result !== false, () => false);
    void loaded.then(shown);
    void loaded.then(async usable => { if (usable && current) setReady(await port); });
    let leave!: () => void;
    const usable = Promise.race([loaded, new Promise<boolean>(resolve => { leave = () => resolve(false); })]);
    const watched = watch(port, {
      changed: unsaved.edited, saveRequested: () => { void saving.current(); },
      exported: file => exporting.current(file), panel: place => placing.current?.(place),
    });
    const close = connect({ moduleId, version, api, usable, run: async (capability, input) => {
      if (changes.has(capability)) told.current.touch?.();
      return perform({ document_: await port, api, unsaved, guardsLeaving }, capability, input);
    } });
    return () => { current = false; leave(); close(); watched(); unwatch(); unsaved.clear(); setReady(undefined); setLoading(true); };
  }, [moduleId, version, element, api, label, load]);
  return loading;
}

/** What Studio can do that leaves the editor holding more than it loaded with. */
const changes: ReadonlySet<string> = new Set([editorCapability.open, editorCapability.provide, editorCapability.replace, editorCapability.run]);

function watch(port: Promise<EditorDocumentPort>, events: EditorDocumentEvents) {
  // A driver that fails to load is reported by the call that needs it.
  const stop = port.then(document_ => document_.watch?.(events), () => undefined);
  return () => { void stop.then(done => done?.()); };
}

/** A tab whose editor is not installed says so, so nothing waits for it to load. */
export function useAbsentEditor(moduleId: string, absent: boolean) {
  useEffect(() => absent ? editorClaims.absent(moduleId) : undefined, [moduleId, absent]);
}

type Connection = {
  moduleId: string; version: string; api: StudioApi; usable: Promise<boolean>;
  run(capability: string, input: unknown): Promise<Record<string, unknown>>;
};

function connect({ moduleId, version, api, usable, run }: Connection) {
  const reporter = createReporter({ bindToken: () => bridge.bindToken(), send: bindToken => api.editors.connect({ moduleId, version, bindToken, tab: studioTabId }) });
  const unmount = editorClaims.mount(moduleId, frameEditor(reporter, usable));
  /** A new token arrives as a stream message, including after a reconnect; listening after the bridge reads it second. */
  const openStream = ({ url }: { url: string }) => {
    const source = new EventSource(url);
    queueMicrotask(() => source.addEventListener('message', () => reporter.report()));
    return source;
  };
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** The bridge closes a failed stream and leaves reconnecting to its host. */
  const lost = () => { clearTimeout(retry); retry = setTimeout(returned, 2_000); };
  const bridge = createFrontendSessionBridge({ baseUrl: location.origin, endpointPrefix: '/api/frontend-sessions', openStream },
    { capabilityIds: Object.values(editorCapability), executors: { 'editor.': run }, onError: lost });
  const returned = () => { void bridge.rebind().then(() => reporter.report(true), () => undefined); };
  addEventListener('focus', returned);
  return () => {
    unmount();
    clearTimeout(retry);
    removeEventListener('focus', returned);
    bridge.close();
  };
}

/** `guardsLeaving`: the editor itself would stop its page from being left now. */
type Page = { document_: EditorDocumentPort; api: StudioApi; unsaved: UnsavedGuard; guardsLeaving(): boolean };
type Handler = (page: Page, input: unknown) => Promise<Record<string, unknown>>;

const handlers: Readonly<Record<string, Handler>> = {
  [editorCapability.saved]: filed,
  [editorCapability.open]: async ({ document_, api }, input) => {
    const { transfer, name } = editorRequest.open.parse(input);
    await document_.open({ name, bytes: await api.editors.read(transfer) });
    return {};
  },
  [editorCapability.provide]: async ({ document_, api }, input) => {
    const { transfer, name } = editorRequest.provide.parse(input);
    await document_.provide?.({ name, bytes: await api.editors.read(transfer) });
    return {};
  },
  [editorCapability.save]: async ({ document_, api, unsaved, guardsLeaving }, input) => {
    const { reply } = editorRequest.save.parse(input);
    const working = guardsLeaving();
    const { name, bytes } = await document_.save();
    // The editor now counts its work as saved, but so far only Studio has it: this may be a look, or the Library may refuse it.
    if (working) unsaved.changed(name);
    await api.editors.write(reply, bytes);
    return { name };
  },
  [editorCapability.replace]: swap,
  [editorCapability.screen]: screen,
  [editorCapability.run]: async ({ document_ }, input) => {
    const { steps } = editorRequest.run.parse(input);
    return { results: await commandsOf(document_).run(steps) };
  },
  [editorCapability.revert]: async ({ document_ }) => {
    await commandsOf(document_).revert();
    return {};
  },
  [editorCapability.look]: async ({ document_, api }, input) => {
    const { reply } = editorRequest.look.parse(input);
    const { picture, text, missing } = await commandsOf(document_).look();
    if (!picture) return { text, missing };
    await api.editors.write(reply, picture);
    return { text };
  },
};

/** The Library has the document that the last save took. */
async function filed({ document_, unsaved }: Page, input: unknown) {
  const document = document_.filed?.();
  unsaved.saved(editorRequest.saved.parse(input).name);
  if (!unsaved.isEdited()) return {};
  // A save reaches one document. Edits in another one stay unsaved, and so do all of them when it cannot be told whose they are.
  const only = document_.others ? !await document_.others().catch(() => true) : document === undefined;
  if (only) unsaved.kept();
  else if (document !== undefined) unsaved.kept(document);
  return {};
}

async function screen({ document_, api, unsaved }: Page, input: unknown) {
  const { inputs, reply } = editorRequest.screen.parse(input);
  if (!document_.screen) throw new Error('This editor page cannot show its screen.');
  // A click or a key can change the document.
  if (inputs.length) unsaved.edited();
  await api.editors.write(reply, await document_.screen(inputs));
  return {};
}

function commandsOf({ commands }: EditorDocumentPort) {
  if (!commands) throw new Error('This editor page takes no commands.');
  return commands;
}

export async function perform(page: Page, capability: string, input: unknown) {
  const handler = handlers[capability];
  if (!handler) throw new Error('The editor page cannot do this.');
  return handler(page, input);
}

export async function swap({ document_, api, unsaved, guardsLeaving }: Page, input: unknown) {
  const { transfer, name, expected, reply, stepCount } = editorRequest.replace.parse(input);
  const next = { name, bytes: await api.editors.read(transfer) };
  /** Refused once the server has stopped waiting, so that an edit landing too late is taken back out. */
  const deliver = (document: EditorDocument) => api.editors.write(reply, document.bytes);
  const working = guardsLeaving();
  // A swap that fails part way reopens the previous document as a new file, which the editor also counts as saved.
  const result = await document_.replace({ expected, next, deliver, stepCount })
    .catch((error: unknown) => { unsaved.changed(name); throw error; });
  const now = result.replaced ? result.saved : result.current;
  // Even one that replaces nothing has made the editor save.
  if (result.replaced || working) unsaved.changed(now.name);
  if (!result.replaced) await deliver(now);
  return { replaced: result.replaced, name: now.name, ...result.replaced && result.waiting !== undefined && { waiting: result.waiting } };
}
