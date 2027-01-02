import { setTimeout as delay } from 'node:timers/promises';
import {
  editorCapability, editorReply, editorRequest, Refusal, type EditorCapability, type EditorConnection, type LiveEditorDocument, type LiveEditors,
} from '@sanaa/contracts';
import type { PageSessions } from './sessions.js';
import type { Transfers } from './transfers.js';

type Deps = { sessions: PageSessions; transfers: Transfers; connectMs?: number; callMs?: number };
/** One editor in one Studio tab. */
type Place = { moduleId: string; tab: string };
/** `newest`: by module, the tab whose editor connected last. */
type Page = { connections: Map<string, EditorConnection>; newest: Map<string, string>; deps: Deps };
type Call = { place: Place; capability: EditorCapability; input: Record<string, unknown>; signal: AbortSignal };

/** Says what the caller can do itself: open the page, or use the module's tools that need no editor. */
const notOpen = (moduleId: string) => 'The editor is not open in Studio. Open it with studio.navigate (route "/modules/' + moduleId
  + '/editor") and try again, or work on the Library item with this module\'s other tools, which need no editor.';
/** Another tab may have it open, but a reply or a save keeps to the tab that started it. */
const notOpenThere = (moduleId: string) => 'The editor is not open in the Studio tab that asked for this. Open it there with studio.navigate (route "/modules/'
  + moduleId + '/editor") while the owner can see that tab, or work on the Library item with this module\'s other tools, which need no editor.';
const keyOf = ({ moduleId, tab }: Place) => moduleId + ' ' + tab;
const connectMs = 20_000;
const callMs = 90_000;

/** The server's side of the live editor pages: the page of each module in one tab answers, over its Jini frontend session. */
export function createLiveEditors(deps: Deps) {
  const page: Page = { connections: new Map(), newest: new Map(), deps };
  const editors: LiveEditors = {
    newestTab: moduleId => page.newest.get(moduleId),
    async connect({ moduleId, version, signal, tab }) {
      const connected = await waitFor(page, { moduleId, tab }, signal);
      if (connected.version !== version) {
        throw new Refusal('unavailable', 'The open editor runs version ' + connected.version + ' but the engine is ' + version + '. Reload Studio.');
      }
      return port(page, { moduleId, tab: connected.tab }, signal);
    },
  };
  return { editors, register: (connection: EditorConnection) => {
    page.connections.set(keyOf(connection), connection);
    page.newest.set(connection.moduleId, connection.tab);
  } };
}

async function waitFor(page: Page, { moduleId, tab }: { moduleId: string; tab: string | undefined }, signal: AbortSignal) {
  const until = Date.now() + (page.deps.connectMs ?? connectMs);
  for (;;) {
    const place = tab ?? page.newest.get(moduleId);
    const connected = place === undefined ? undefined : page.connections.get(keyOf({ moduleId, tab: place }));
    if (connected) return connected;
    if (Date.now() >= until) throw new Refusal('unavailable', (tab === undefined ? notOpen : notOpenThere)(moduleId));
    await delay(200, undefined, { signal });
  }
}

function swapTime(steps: unknown) {
  return 180_000 + Math.min(Number(steps ?? 1), 7) * 10_000;
}

async function call(page: Page, { place, capability, input, signal }: Call) {
  const { moduleId, tab } = place;
  const connection = page.connections.get(keyOf(place));
  // A run of many commands gets as long for each as a single call does.
  const commands = Array.isArray(input.steps) ? input.steps.length : 1;
  // A PhotoCraft swap includes two downloads, a picker and time to restore the original on failure.
  const swap = moduleId === 'photocraft' && capability === editorCapability.replace;
  const ms = swap ? swapTime(input.stepCount) : callMs;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(Math.min((page.deps.callMs ?? ms) * Math.max(1, commands), 2 ** 31 - 1))]);
  const answer = connection && await page.deps.sessions.invoke(connection.bindToken, { capabilityId: capability, input, signal: limit })
    .catch((error: unknown) => {
      if (swap && limit.aborted) throw new Refusal('unavailable', 'The PhotoCraft edit took too long. Send it in smaller edits.');
      throw refusal(error, limit);
    });
  if (answer) return answer.output;
  if (connection && page.connections.get(keyOf(place)) === connection) {
    page.connections.delete(keyOf(place));
    if (page.newest.get(moduleId) === tab) page.newest.delete(moduleId);
  }
  throw new Refusal('unavailable', notOpen(moduleId));
}

/** A page's own words for what went wrong reach the caller. */
function refusal(error: unknown, signal: AbortSignal) {
  // The page is not stopped by this, so what it was asked to run may still happen.
  if (signal.aborted) return new Refusal('unavailable', 'The editor page did not answer in time and may still be working. '
    + 'Keep the editor tab visible, and check the document before trying again.');
  return new Refusal('unavailable', error instanceof Error ? error.message : 'The editor page could not finish this.');
}

function port(page: Page, place: Place, signal: AbortSignal): LiveEditorDocument {
  const { transfers } = page.deps;
  const run = (capability: EditorCapability, input: Record<string, unknown>) => call(page, { place, capability, input, signal });
  return {
    tab: place.tab,
    open: ({ name, bytes }) => withTransfer(transfers, bytes, async transfer => {
      editorReply.open.parse(await run(editorCapability.open, editorRequest.open.parse({ transfer, name })));
    }),
    provide: ({ name, bytes }) => withTransfer(transfers, bytes, async transfer => {
      editorReply.provide.parse(await run(editorCapability.provide, editorRequest.provide.parse({ transfer, name })));
    }),
    saved: async name => { editorReply.saved.parse(await run(editorCapability.saved, editorRequest.saved.parse({ name }))); },
    save: () => withTransfer(transfers, undefined, async reply => {
      const { name } = editorReply.save.parse(await run(editorCapability.save, { reply }));
      return { name, bytes: received(transfers, reply) };
    }),
    replace: ({ expected, next, stepCount }) => withTransfer(transfers, next.bytes, transfer => withTransfer(transfers, undefined, async reply => {
      const input = editorRequest.replace.parse({ stepCount, transfer, name: next.name, expected, reply });
      const { replaced, name, waiting } = editorReply.replace.parse(await run(editorCapability.replace, input));
      // An editor that has not answered since saved nothing to send back.
      if (waiting !== undefined) return { replaced: true, saved: { name, bytes: next.bytes }, waiting };
      const document = { name, bytes: received(transfers, reply) };
      return replaced ? { replaced, saved: document } : { replaced, current: document };
    })),
    screen: inputs => withTransfer(transfers, undefined, async reply => {
      editorReply.screen.parse(await run(editorCapability.screen, editorRequest.screen.parse({ inputs, reply })));
      return received(transfers, reply);
    }),
    commands: {
      run: async steps => editorReply.run.parse(await run(editorCapability.run, editorRequest.run.parse({ steps }))).results,
      revert: async () => { editorReply.revert.parse(await run(editorCapability.revert, {})); },
      look: () => withTransfer(transfers, undefined, async reply => {
        const { text, missing } = editorReply.look.parse(await run(editorCapability.look, { reply }));
        return missing === undefined ? { text, picture: received(transfers, reply) } : { text, missing };
      }),
    },
  };
}

async function withTransfer<T>(transfers: Transfers, bytes: Uint8Array | undefined, work: (id: string) => Promise<T>) {
  const id = transfers.open(bytes);
  try { return await work(id); }
  finally { transfers.close(id); }
}

function received(transfers: Transfers, id: string) {
  const bytes = transfers.read(id);
  if (!bytes) throw new Refusal('unavailable', 'The editor page did not send the document.');
  return bytes;
}
