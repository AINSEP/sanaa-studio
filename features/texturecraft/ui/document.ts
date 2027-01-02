import { type EditorDocument, type EditorDocumentPort, ReleaseBlocked, swapDocument } from '@sanaa/contracts';
import {
  captureDownload, chooseFile, editorLoadMs, type EditorView, filedCopy, frameView, guardsLeaving, holdInput, pageCalls,
  pause, pressKey, releaseEditor, until,
} from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about TextureCraft's page. It has no embedding mode and no page object: Studio types its
 * shortcuts on the canvas, answers its file picker and takes the file its Save would download. It holds one project,
 * which opening another replaces, and it names a saved file after the project, not after the file it was opened from.
 */

const busy = 'TextureCraft did not answer. Open a project in it, close any open dialog in the editor and keep its tab visible.';
const unsaved = 'The project in TextureCraft has unsaved work. Save it first (Save to Library), then open the other one.';
/** Time for TextureCraft to read a project and draw it. */
const openMs = 2_500;
const keys = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
} as const;

/** The name Studio opened the project under, and the name TextureCraft saves that project as. */
type Names = { opened?: string; saved?: string };

function texturePage(view: EditorView, names: Names) {
  const canvas = (ms = 30_000) => until(() => view.document.getElementById('texturecraft_loading')
    ? undefined : view.document.getElementById('texturecraft_canvas') ?? undefined,
  'TextureCraft is still loading. Try again in a moment.', ms);
  const download = async () => {
    const target = await canvas();
    return captureDownload(view, { ask: () => pressKey(view, target, keys.save), blocked: busy });
  };
  return {
    loaded: (ms: number) => canvas(ms).then(() => true, () => false),
    /** Unsaved work is never replaced: a swap has just saved it, and an owner is told to. */
    async open({ name, bytes }: EditorDocument) {
      const target = await canvas();
      // With unsaved work TextureCraft would ask before showing its picker, in a dialog no key answers.
      if (guardsLeaving(view)) throw new Error(unsaved);
      const file = new view.File([new Uint8Array(bytes)], name);
      await chooseFile(view, { ask: () => pressKey(view, target, keys.open), file, blocked: busy });
      await pause(openMs);
      Object.assign(names, { opened: name, saved: (await download()).name });
    },
    async save(): Promise<EditorDocument> {
      const { name, bytes } = await download();
      return { name: name === names.saved ? names.opened! : name, bytes };
    },
    /** Nothing to do: the next project takes this one's place. */
    close: async () => undefined,
  };
}

/** The project in one embedded TextureCraft. */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const calls = pageCalls(frame);
  const names: Names = {};
  const copy = filedCopy();
  /** TextureCraft counted unsaved work as saved when Studio took the project, and the Library has not got it since. */
  let unfiled = false;
  const run = <T>(work: (page: ReturnType<typeof texturePage>, view: EditorView) => Promise<T>) => calls(() => {
    const view = frameView(frame);
    return work(texturePage(view, names), view);
  });
  return {
    loaded: async () => !!frame.contentWindow && texturePage(frame.contentWindow as EditorView, names).loaded(editorLoadMs),
    open: next => run(page => {
      if (unfiled) throw new Error(unsaved);
      return page.open(next);
    }),
    save: () => run(async (page, view) => {
      const working = guardsLeaving(view);
      const saved = copy.took(await page.save());
      if (working) unfiled = true;
      return saved;
    }),
    filed: () => {
      unfiled = false;
      return copy.filed();
    },
    // One project, and TextureCraft says itself whether it has unsaved work. Asked before saving, which clears it.
    release: () => releaseEditor(calls, () => frameView(frame), async view => {
      if (guardsLeaving(view)) throw new ReleaseBlocked('unsaved');
      await copy.confirm(await texturePage(view, names).save());
    }),
    replace: request => run(async (page, view) => {
      if (guardsLeaving(view)) unfiled = true;
      const release = holdInput(view);
      try { return await swapDocument(page, request); }
      finally { release(); }
    }),
  };
}
