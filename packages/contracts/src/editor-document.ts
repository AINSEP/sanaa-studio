import { z } from 'zod';

/** What an editor page can be asked to do with its open document, as frontend session capability IDs. */
export const editorCapability = {
  open: 'editor.open', provide: 'editor.provide', save: 'editor.save', replace: 'editor.replace', saved: 'editor.saved',
  run: 'editor.run', revert: 'editor.revert', look: 'editor.look', screen: 'editor.screen',
} as const;
export type EditorCapability = typeof editorCapability[keyof typeof editorCapability];

/** File bytes travel over plain HTTP, never through the session: a call names a transfer that holds or receives them. */
export const editorTransferPath = '/api/editor/transfers/';
export const editorConnectionPath = '/api/editor/connection';

/**
 * A page reports which module and pinned version it has mounted, with its live session's bind token. `tab` names the
 * Studio tab, and stays the same when its session reconnects with a new token.
 */
export const editorConnection = z.strictObject({
  moduleId: z.string().min(1).max(64), version: z.string().min(1).max(32), bindToken: z.string().min(1).max(200), tab: z.string().min(1).max(64),
});
export type EditorConnection = z.output<typeof editorConnection>;

const transfer = z.string().min(1).max(64);
const documentName = z.string().min(1).max(200);
/** One command of an editor that takes commands on its open document. */
export const editorStep = z.strictObject({ command: z.string().min(1).max(128), params: z.record(z.string(), z.unknown()) });
export type EditorStep = z.output<typeof editorStep>;
const point = z.number().int().min(0).max(4096);
/** One press on an editor's screen: a key on its own, or a click at a pixel of its screen picture. */
export const editorInput = z.union([
  z.strictObject({ key: z.string().regex(/^(Enter|Escape|Tab|Space|Arrow(Up|Down|Left|Right)|[a-z0-9])$/) }),
  z.strictObject({ x: point, y: point }),
]);
export type EditorInput = z.output<typeof editorInput>;
export const editorRequest = {
  open: z.strictObject({ transfer, name: documentName }),
  provide: z.strictObject({ transfer, name: documentName }),
  save: z.strictObject({ reply: transfer }),
  saved: z.strictObject({ name: documentName }),
  replace: z.strictObject({ stepCount: z.number().int().positive().optional(), transfer, name: documentName, expected: z.string().regex(/^[0-9a-f]{64}$/), reply: transfer }),
  run: z.strictObject({ steps: z.array(editorStep).min(1) }),
  revert: z.strictObject({}),
  look: z.strictObject({ reply: transfer }),
  screen: z.strictObject({ inputs: z.array(editorInput).max(8), reply: transfer }),
};
export const editorReply = {
  open: z.object({}),
  provide: z.object({}),
  save: z.object({ name: documentName }),
  saved: z.object({}),
  replace: z.object({ replaced: z.boolean(), name: documentName, waiting: z.string().optional() }),
  run: z.object({ results: z.array(z.string()) }),
  revert: z.object({}),
  look: z.object({ text: z.string(), missing: z.string().optional() }),
  screen: z.object({}),
};

/**
 * What a page driver says in its error when the editor did not react to it, as happens while the editor shows a box that
 * waits for an answer.
 */
export const editorUnanswered = 'did not answer';
export const unanswered = (error: unknown) => String((error as { message?: unknown } | undefined)?.message ?? error).includes(editorUnanswered);

export type EditorDocument = { name: string; bytes: Uint8Array };
/** A PNG picture, or why none could be taken. */
export type EditorPicture = { picture: Uint8Array; missing?: undefined } | { picture?: undefined; missing: string };
/** What the open document looks like: what the editor says about it, and its picture when one could be taken. */
export type EditorLook = EditorPicture & { text: string };
/**
 * For an editor whose page takes commands: they run on the open document itself, so the owner's hand edits and the
 * editor's own undo history stay. `revert` takes back the last `run` while nothing else has changed the document.
 */
export type EditorCommands = {
  run(steps: readonly EditorStep[]): Promise<string[]>;
  revert(): Promise<void>;
  look(): Promise<EditorLook>;
};
/**
 * `deliver` hands the swapped-in document to whoever asked, as part of the swap: one they cannot take is undone, for
 * they record no undo for it.
 */
export type ReplaceRequest = { stepCount?: number | undefined; expected: string; next: EditorDocument; deliver?(saved: EditorDocument): Promise<unknown> };
/**
 * `saved` is the new document as the editor saves it; `current` is the newer document that was left alone. With
 * `waiting`, the editor was given the new document and has not answered since, for that reason: `saved` is then the
 * document it was given, not one it saved.
 */
export type ReplaceResult = { replaced: true; saved: EditorDocument; waiting?: string } | { replaced: false; current: EditorDocument };

/** Studio's light or dark, as an editor page is asked to wear it. */
export type ColorScheme = 'light' | 'dark';

/** A pinned editor that reads its appearance from a same-origin setting at startup. */
export type EditorStartupTheme = {
  key: string;
  /** Let the editor migrate an older settings record if it has not created the current one yet. */
  legacyKey?: string;
  read(raw: string | null): ColorScheme | undefined;
  update(raw: string | null, scheme: ColorScheme): string | undefined;
  /** Settings the editor must have started with for `release` to check it. Gives `raw` back when it has them. */
  prepare?(raw: string | null): string | null;
};

/**
 * Why an editor that could be reloaded was left as it is. `unconfirmed`: it no longer saves as what the Library got.
 * `unsaved`: it holds work newer than that. `other-documents`: another document in it may not be saved. `unchecked`:
 * the other documents could not be looked at.
 */
export type ReleaseBlock = 'unconfirmed' | 'unsaved' | 'other-documents' | 'unchecked';
export class ReleaseBlocked extends Error {
  constructor(readonly block: ReleaseBlock) { super('The editor cannot be reloaded now: ' + block + '.'); }
}

/**
 * The active document of one editor. The page side implements it over the embedded editor; the server side implements it
 * over the page's session. `replace` swaps the document only if it still saves as the bytes with SHA-256 `expected`.
 */
export type EditorDocumentPort = {
  open(document: EditorDocument): Promise<void>;
  save(): Promise<EditorDocument>;
  replace(request: ReplaceRequest): Promise<ReplaceResult>;
  /** Only for an editor whose documents refer to other files: have one at hand, by name, for a document opened next. */
  provide?(file: EditorDocument): Promise<void>;
  /** Only for an editor whose page takes commands. */
  commands?: EditorCommands;
  /**
   * Only for an editor Studio can picture and press: press `inputs` on it, then give a PNG of its whole screen, so a
   * box it shows can be read and answered.
   */
  screen?(inputs: readonly EditorInput[]): Promise<Uint8Array>;
  /** Page side only, for an editor that reports what happens in it. Returns how to stop listening. */
  watch?(events: EditorDocumentEvents): () => void;
  /** Page side only, for an editor that shows nothing while it loads: resolves once it has something to show. */
  loaded?(): Promise<unknown>;
  /**
   * Turn the editor's own interface light or dark, once its page is loaded and when Studio's theme changes. It is a
   * setting of the editor, never an edit: no document change, undo step, dialog or reload. `accent` is Studio's accent
   * colour as #rrggbb, for an editor with a setting for it.
   */
  theme?(scheme: ColorScheme, accent?: string): Promise<unknown>;
  /**
   * Page side only: the Library now has what the last `save` gave. Names that document as `changed` does, for an editor
   * that tells its documents apart.
   */
  filed?(): string | undefined;
  /**
   * Page side only, for an editor that holds several documents: whether another one is open besides the one in front. Its
   * Save only reaches the front one.
   */
  others?(): Promise<boolean>;
  /**
   * Page side only, for an editor Studio can reload: check that throwing its page away loses nothing, given that the
   * Library has its open document. Rejects, leaving every document in place, when that is not certain (with
   * `ReleaseBlocked`, or the editor's own failure to answer). Once it resolves, the port takes no more calls.
   */
  release?(): Promise<void>;
};
/** Where the chat goes on an editor page: `over` the editor's own right-hand column, or `beside` a narrowed editor. */
export type EditorPanelPlace = 'over' | 'beside';
/**
 * `changed`: the open document was edited in place, by hand or by commands; `document` names it, always the same way, for
 * an editor that tells its documents apart. `saveRequested`: the owner used the editor's own Save. `exported`: the editor
 * handed over a file that is not the open document, such as an export, where on its own it would have downloaded it.
 * `panel`: the editor's right-hand column appeared (`over`) or went away (`beside`), for an editor that does not always
 * show it.
 */
export type EditorDocumentEvents = {
  changed(document?: string): void; saveRequested(): void; exported?(file: EditorDocument): void; panel?(place: EditorPanelPlace): void;
};
/**
 * A page's document as the server holds it: `saved` tells the page the Library now has the document of that name. Every
 * call goes to the one Studio tab it was connected to, `tab`, or is refused once that tab is gone.
 */
export type LiveEditorDocument = EditorDocumentPort & { tab?: string; saved(name: string): Promise<void> };
/** How a swap recognises the document it expects: the SHA-256 of its saved bytes. */
export async function documentDigest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
/**
 * The server's view of editor pages. `connect` waits briefly for a page of this module at this engine version: the one
 * in `tab`, or without it the one that connected last.
 */
export type LiveEditors = {
  /** Bring a module's editor into view after an agent opens a file. */
  show?(moduleId: string): void;
  /** The tab whose editor of this module connected last. */
  newestTab?(moduleId: string): string | undefined;
  connect(required: { moduleId: string; version: string; signal: AbortSignal; tab?: string | undefined }): Promise<LiveEditorDocument>;
};

/** The three things swapping needs from an editor page. Closing the previous document keeps one tab per round trip. */
export type DocumentPage = {
  open(document: EditorDocument): Promise<unknown>;
  save(): Promise<EditorDocument>;
  close(): Promise<unknown>;
  /**
   * Only for an editor that can hold the edited document next to the one it replaces. While that is the `only` one open,
   * a swap closes it after the edited one has opened, so the editor never stands empty. `closePrevious` closes the one
   * behind, leaves the edited one in front, and says whether it did; a box over the edited one can prevent it, which
   * `held` is told. Nothing is saved while both are open.
   */
  beside?: {
    only(): Promise<boolean>;
    closePrevious(): Promise<boolean>;
    held?(previous: EditorDocument): void;
  };
  /**
   * Whether a new document that opened but failed to save this way may be behind a box that can be answered. The swap
   * then stays instead of being undone, and nothing is typed into the box. Only for an editor with a `screen`, and one
   * that holds several documents: taking such an edit back may open the previous document beside it.
   */
  boxed?(error: unknown): boolean;
};
/** Whether the saved active document is still the one with SHA-256 `expected`. */
export type Unchanged = (current: EditorDocument, expected: string) => Promise<boolean>;

const sameBytes: Unchanged = async (current, expected) => await documentDigest(current.bytes) === expected;

/**
 * Swap the active document for `next` if it still is the one the caller edited; otherwise hand back what is there now.
 * An editor whose saves differ byte for byte says for itself what `unchanged` means.
 */
export async function swapDocument(page: DocumentPage, { expected, next, deliver }: ReplaceRequest, unchanged = sameBytes): Promise<ReplaceResult> {
  const current = await page.save();
  if (current.name !== next.name || !await unchanged(current, expected)) return { replaced: false, current };
  const beside = await page.beside?.only() ? page.beside : undefined;
  if (!beside) await page.close();
  return { replaced: true, ...await openOrRestore(page, { next, deliver, beside }, current) };
}

type Opening = Omit<ReplaceRequest, 'expected'> & { beside: DocumentPage['beside'] };

/** Unless a box is up, a failure leaves only the previous document open, so what the caller is told matches the screen. */
async function openOrRestore(page: DocumentPage, { next, deliver, beside }: Opening, previous: EditorDocument) {
  let open = beside !== undefined;
  const restore = async (error: unknown): Promise<never> => {
    if (!open) await page.open(previous);
    throw error;
  };
  await page.open(next).catch(restore);
  if (beside) {
    open = !await beside.closePrevious().catch(() => false);
    if (open) beside.held?.(previous);
  }
  const saved = async () => {
    const document = await page.save();
    await deliver?.(document);
    return document;
  };
  return saved().then(document => ({ saved: document }), async (error: unknown) => {
    if (page.boxed?.(error)) return { saved: next, waiting: (error as Error).message };
    await page.close();
    return restore(error);
  });
}
