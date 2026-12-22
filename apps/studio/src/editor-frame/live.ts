import { useEffect } from 'react';
import { createFrontendSessionBridge } from '@jini-ai/chat/browser/frontend-session-bridge';
import { editorCapability, editorRequest, type CraftEditorPage, type EditorDocumentPort } from '@sanaa/contracts';
import { editorDocuments } from '../module-views.js';
import type { StudioApi } from '../shared/api.js';

/**
 * Let server tools reach the document open in this frame, over a Jini frontend session. The newest page wins, so a page
 * reports itself again when the owner returns to it or its session reconnects.
 */
export function useEditorSession(site: CraftEditorPage, element: HTMLIFrameElement | null, api: StudioApi) {
  const { moduleId, version } = site;
  useEffect(() => {
    const load = editorDocuments[moduleId]?.driver;
    if (!element || !load) return;
    let document_: Promise<EditorDocumentPort> | undefined;
    const port = () => document_ ??= load().then(create => create(element));
    return connect({ moduleId, version, api, run: async (capability, input) => perform(await port(), api, capability, input) });
  }, [moduleId, version, element, api]);
}

type Connection = {
  moduleId: string; version: string; api: StudioApi; run(capability: string, input: unknown): Promise<Record<string, unknown>>;
};

function connect({ moduleId, version, api, run }: Connection) {
  let reported: string | undefined;
  const report = (again = false) => {
    const bindToken = bridge.bindToken();
    if (!bindToken || (!again && bindToken === reported)) return;
    reported = bindToken;
    void api.editors.connect({ moduleId, version, bindToken }).catch(() => { reported = undefined; });
  };
  /** A new token arrives as a stream message, including after a reconnect; listening after the bridge reads it second. */
  const openStream = ({ url }: { url: string }) => {
    const source = new EventSource(url);
    queueMicrotask(() => source.addEventListener('message', () => report()));
    return source;
  };
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** The bridge closes a failed stream and leaves reconnecting to its host. */
  const lost = () => { clearTimeout(retry); retry = setTimeout(returned, 2_000); };
  const bridge = createFrontendSessionBridge({ baseUrl: location.origin, endpointPrefix: '/api/frontend-sessions', openStream },
    { capabilityIds: Object.values(editorCapability), executors: { 'editor.': run }, onError: lost });
  const returned = () => { void bridge.rebind().then(() => report(true), () => undefined); };
  addEventListener('focus', returned);
  return () => {
    clearTimeout(retry);
    removeEventListener('focus', returned);
    bridge.close();
  };
}

async function perform(document_: EditorDocumentPort, api: StudioApi, capability: string, input: unknown) {
  if (capability === 'editor.open') {
    const { transfer, name } = editorRequest.open.parse(input);
    await document_.open({ name, bytes: await api.editors.read(transfer) });
    return {};
  }
  if (capability === 'editor.save') {
    const { reply } = editorRequest.save.parse(input);
    const { name, bytes } = await document_.save();
    await api.editors.write(reply, bytes);
    return { name };
  }
  return swap(document_, api, input);
}

async function swap(document_: EditorDocumentPort, api: StudioApi, input: unknown) {
  const { transfer, name, expected, reply } = editorRequest.replace.parse(input);
  const result = await document_.replace({ expected, next: { name, bytes: await api.editors.read(transfer) } });
  const now = result.replaced ? result.saved : result.current;
  await api.editors.write(reply, now.bytes);
  return { replaced: result.replaced, name: now.name };
}
