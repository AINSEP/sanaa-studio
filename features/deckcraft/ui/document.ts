import { commandDocument, decodeBase64, documentDigest, type EditorDocumentPort, frameView, hostPage, pageApi } from '@sanaa/contracts';

/*
 * Everything Studio knows about DeckCraft's page. It is opened with `?host=parent`, DeckCraft's documented embedding
 * mode, which opens posted files and hands over saves and exports, and publishes `window.deckcraft` for commands.
 */

/** DeckCraft shows an opened file a few frames after it is posted, and does not confirm it. */
const settleMs = 1_000;

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const host = hostPage(frame, { label: 'DeckCraft', prefix: 'deckcraft', documents: /\.(deckcraft|pptx|potx|ppsx)$/i });
  const api = () => pageApi(frameView(frame), 'deckcraft');
  const execute = async (command: string, params = {}) => (await api()).execute(command, params);
  const contents = async () => decodeBase64((await execute('file.saveBytes') as { data: string }).data);
  return commandDocument(frame, {
    loaded: host.loaded,
    open: async document => {
      if (!await host.loaded()) throw new Error('DeckCraft did not start.');
      host.post(document);
      await host.wait(settleMs);
    },
    save: () => host.file(() => execute('file.save')),
    execute: ({ command, params }) => execute(command, params),
    // DeckCraft lists no history, but writes the same presentation as the same bytes.
    mark: async () => documentDigest(await contents()),
    undo: () => execute('edit.undo'),
    look: async () => {
      const { data } = await (await api()).screenshot();
      return { picture: decodeBase64(String(data)), text: JSON.stringify(await execute('document.inspect')) };
    },
    watch: host.watch,
  });
}
