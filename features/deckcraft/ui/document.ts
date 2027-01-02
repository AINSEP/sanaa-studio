import { documentDigest, type EditorDocumentPort } from '@sanaa/contracts';
import { commandDocument, decodeBase64, encodeBase64, frameView, hostPage, type PageApi, pageApi } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about DeckCraft's page. It is opened with `?host=parent`, DeckCraft's documented embedding
 * mode, which opens posted files and hands over saves and exports, and publishes `window.deckcraft` for commands.
 */

const picture = /\.(png|jpe?g)$/i;
/** DeckCraft shows an opened file a few frames after it is posted, and does not confirm it. */
const settleMs = 1_000;
/** `request` reaches any method of DeckCraft's control channel. */
type Page = PageApi & {
  request(method: string, params: object): Promise<unknown>;
  uiInspect(): Promise<{ documents: readonly unknown[] }>;
};

/**
 * DeckCraft 0.20.0 gives a presentation no id, so the one in front is told by its file name and by how many are open.
 * One that was never saved is named as its first Save will call it, so that saving does not read as a switch.
 */
async function inFront(page: Page) {
  const { path, title } = await page.execute('document.inspect') as { path?: string | null; title: string };
  const { documents } = await page.uiInspect();
  return JSON.stringify([path ?? title + '.deckcraft', documents.length]);
}

/**
 * A screenshot needs a frame the page has just drawn, which a hidden window or a headless browser does not give.
 * DeckCraft then renders the current slide itself, with its `ui.render` method.
 */
async function pictureOf(page: Page) {
  try {
    return String((await page.screenshot()).data);
  } catch (error) {
    if (!String(error).includes('no frame was presented')) throw error;
    return (await page.request('ui.render', {}) as { png: string }).png;
  }
}

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const host = hostPage(frame, { label: 'DeckCraft', prefix: 'deckcraft', documents: /\.(deckcraft|pptx|potx|ppsx)$/i });
  const api = () => pageApi<Page>(frameView(frame), 'deckcraft');
  const execute = async (command: string, params = {}) => (await api()).execute(command, params);
  const contents = async () => decodeBase64((await execute('file.saveBytes') as { data: string }).data);
  const port = commandDocument(frame, {
    loaded: host.loaded,
    open: async document => {
      if (!await host.loaded()) throw new Error('DeckCraft did not start.');
      if (picture.test(document.name)) return execute('insert.picture', { data: encodeBase64(document.bytes), name: document.name });
      host.post(document);
      await host.wait(settleMs);
    },
    opens: document => picture.test(document.name) ? 'into' : 'beside',
    save: () => host.file(() => execute('file.save')),
    execute: ({ command, params }) => execute(command, params),
    // DeckCraft lists no history, but writes the same presentation as the same bytes.
    mark: async () => documentDigest(await contents()),
    document: async () => inFront(await api()),
    count: async () => (await (await api()).uiInspect()).documents.length,
    undo: () => execute('edit.undo'),
    look: async () => ({
      text: JSON.stringify(await execute('document.inspect')),
      picture: async () => decodeBase64(await pictureOf(await api())),
    }),
    watch: host.watch,
  });
  return { ...port, theme: scheme => execute('view.dark', { on: scheme === 'dark' }) };
}
