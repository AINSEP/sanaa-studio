import { type EditorDocument, type EditorDocumentPort } from '@sanaa/contracts';
import { commandDocument, frameView, type HostPage, hostPage, pageApi } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about LightCraft's page. It is opened with `?host=parent`, LightCraft's embedding mode, which
 * imports a posted picture into LightCraft's own library and hands over exports, and publishes `window.lightcraft`.
 * LightCraft has no document file: the open document is the active photo of its library.
 */

/** `command` answers JSON text, or rejects with its message as a plain string. */
type Api = { command(id: string, params: string): Promise<string> };
type Photo = {
  id: number; file_name: string; content_hash: string; width: number; height: number; rating: number; flag: string;
  history: unknown; develop: Readonly<Record<string, unknown>>;
};
type Entry = { command: string; params: { paths?: string[] } };

/** A first import waits for LightCraft to finish starting, which takes tens of seconds without a graphics card. */
const importChecks = 1_200;
const settleChecks = 100;
const checkPauseMs = 100;
/** Large enough to judge a develop edit, small enough for the model. */
const lookEdge = 1_600;
const formats: Readonly<Record<string, string>> = { jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp' };

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  // No file LightCraft hands over is a document of its own: each is an export.
  const host = hostPage(frame, { label: 'LightCraft', prefix: 'lightcraft', documents: /(?!)/ });
  const light = calls(frame);
  /** The name Studio posted each photo under: a picture already in the library keeps its first name. */
  const posted = new Map<number, string>();
  /** Each photo's settings as opened, saved or first seen. */
  const clean = new Map<number, string>();
  const settled = async (photo?: Photo) => {
    const { id, develop } = photo ?? await light.active();
    clean.set(id, JSON.stringify(develop));
  };
  const developed = (photo: Photo, path: string, options: object) =>
    host.file(() => light.run('app.export', { ids: [photo.id], path, longEdge: 0, ...options }));

  const port = commandDocument(frame, {
    loaded: host.loaded,
    open: async document => {
      if (!await host.loaded()) throw new Error('LightCraft did not start.');
      const id = await imported(host, light, document);
      await light.run('library.select', { ids: [id], active: id });
      posted.set(id, document.name);
      await settled();
    },
    save: async () => {
      const photo = await light.active();
      const name = posted.get(photo.id) ?? photo.file_name;
      const extension = /\.(jpe?g|webp)$/i.exec(name)?.[1]?.toLowerCase() ?? 'png';
      const path = name.replace(/\.[^.]+$/, '') + '.' + extension;
      const { bytes } = await developed(photo, path, { format: formats[extension] ?? 'png' });
      await settled(photo);
      return { name: path, bytes };
    },
    execute: ({ command, params }) => runSettled(host, light, { command, params }),
    mark: () => light.active().then(({ id, develop }) => JSON.stringify([id, develop])),
    document: async () => String((await light.active()).id),
    lasting: true,
    // LightCraft's Undo spans its whole library, so the photo's earlier settings are put back instead.
    undo: target => light.run('develop.merge', { settings: (JSON.parse(target) as [number, unknown])[1], label: 'Undo AI edit' }),
    unsaved: async () => {
      const photo = await light.active();
      if (!clean.has(photo.id)) await settled(photo);
      return clean.get(photo.id) !== JSON.stringify(photo.develop);
    },
    look: async () => {
      const photo = await light.active();
      const { file_name, width, height, rating, flag, history, develop } = photo;
      const picture = async () => (await developed(photo, 'look.png', { format: 'png', longEdge: lookEdge, dontEnlarge: true })).bytes;
      return { text: JSON.stringify({ file_name, width, height, rating, flag, history, develop }), picture };
    },
    // LightCraft's `dirty` message is about its own library still being written to the browser, not about edits.
    watch: events => host.watch({ ...events, changed: () => undefined }),
    silent: true,
  });
  return { ...port, theme: scheme => light.run('view.appearance', { mode: scheme }) };
}

/** What the driver asks LightCraft. */
function calls(frame: HTMLIFrameElement) {
  const run = async (command: string, params: object = {}) => {
    const api = await pageApi<Api>(frameView(frame), 'lightcraft');
    try {
      return JSON.parse(await api.command(command, JSON.stringify(params))) as unknown;
    } catch (error) {
      // What the frame rejects with is a plain string.
      throw new Error(String((error as { message?: unknown }).message ?? error));
    }
  };
  return { run, active: async () => await run('photo.inspect') as Photo };
}
type Calls = ReturnType<typeof calls>;

/** Some commands, such as Auto, answer before the photo has changed. */
async function runSettled(host: HostPage, light: Calls, { command, params }: { command: string; params: object }) {
  const before = await light.active().then(photo => JSON.stringify(photo.develop), () => '');
  const result = await light.run(command, params);
  if (!(result as { pending?: unknown } | null)?.pending) return result;
  for (let check = 0; check < settleChecks; check += 1) {
    if (JSON.stringify((await light.active()).develop) !== before) break;
    await host.wait(checkPauseMs);
  }
  return result;
}

/** Post a picture and give the ID of its photo, which LightCraft may have had already. */
async function imported(host: HostPage, light: Calls, document: EditorDocument) {
  /** The folders, named by content hash, that imports of this file name were made from. */
  const imports = async () => (await light.run('journal.list', { limit: 100_000 }) as Entry[])
    .filter(entry => entry.command === 'library.import')
    .flatMap(entry => entry.params.paths ?? [])
    .filter(path => path.endsWith('/' + document.name));
  const before = (await imports()).length;
  host.post(document);
  for (let check = 0; check < importChecks; check += 1) {
    const found = await imports();
    if (found.length > before) return photoWith(light, found.at(-1)!.split('/').at(-2)!);
    await host.wait(checkPauseMs);
  }
  throw new Error('LightCraft did not import the file.');
}

/** The newest photo with this content. */
async function photoWith(light: Calls, hash: string) {
  const { photos } = await light.run('catalog.query', { filter: {}, limit: 100_000 }) as { photos: { id: number; deleted: boolean }[] };
  for (const { id } of photos.filter(photo => !photo.deleted).sort((a, b) => b.id - a.id)) {
    if ((await light.run('photo.inspect', { id }) as Photo).content_hash === hash) return id;
  }
  throw new Error('LightCraft could not read this file as a photo.');
}
