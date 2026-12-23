import type { EditorPanelPlace } from '@sanaa/contracts';

/*
 * Whether PhotoCraft is showing its Home screen, which has no right-hand column, or a picture, which has one. Its page
 * says neither: the title, the storage and the DOM are the same, the wasm exports nothing, egui draws no accessibility
 * tree and `beforeunload` only tells unsaved work apart. So this reads a thin column near the left edge of its canvas,
 * right after it draws. Home has one flat grey there, which PhotoCraft dithers in its light themes (214 with rows of 213);
 * a picture has the options bar, the tabs and the tools, divided by lines that differ far more in all four of its
 * brightnesses. A frame that cannot be read keeps the last answer.
 */

/** The column read, in the editor's CSS pixels: below the menu row, through where a picture has its bars. */
const column = { x: 10, top: 32, height: 90 };
/** How long after input its drawing is still read, once a picture is showing. */
const recentMs = 5_000;
/** How far a channel of the flat grey strays. A picture's tab strip differs by 9 or more, its dividers by 17 or more. */
const dither = 3;
type View = Window & typeof globalThis;

/** `pixels` are the column's RGBA values. Nothing drawn (transparent) says nothing. */
export function readPlace(pixels: ArrayLike<number>): EditorPanelPlace | undefined {
  let flat = true;
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3] === 0) return undefined;
    for (let channel = 0; channel < 3; channel++) flat &&= Math.abs(pixels[at + channel]! - pixels[channel]!) <= dither;
  }
  return pixels.length ? (flat ? 'beside' : 'over') : undefined;
}

/** Report where the chat goes as PhotoCraft draws. Returns how to stop, leaving its page as it was. */
export function watchHome(frame: HTMLIFrameElement, report: (place: EditorPanelPlace) => void) {
  let stop: (() => void) | undefined;
  let last: EditorPanelPlace | undefined;
  const heard = (place: EditorPanelPlace) => {
    if (place !== last) report(last = place);
  };
  // A page that loads, or reloads after stopping, is a new one.
  const attach = () => {
    stop?.();
    stop = frame.contentWindow ? readFrames(frame.contentWindow as View, () => last, heard) : undefined;
  };
  frame.addEventListener('load', attach);
  attach();
  return () => {
    frame.removeEventListener('load', attach);
    stop?.();
  };
}

/** Read after each frame while Home shows, as a file can take any time to open, and after input otherwise. */
function readFrames(view: View, last: () => EditorPanelPlace | undefined, heard: (place: EditorPanelPlace) => void) {
  const canvas = view.document.getElementById('photocraft_canvas') as HTMLCanvasElement | null;
  if (!canvas) return undefined;
  const read = columnReader(view, canvas);
  let until = Date.now() + recentMs;
  const soon = () => { until = Date.now() + recentMs; };
  const inputs = ['pointerdown', 'pointerup', 'keydown', 'drop', 'change', 'resize'] as const;
  for (const type of inputs) view.addEventListener(type, soon, true);
  const ask = view.requestAnimationFrame;
  const after: View['requestAnimationFrame'] = draw => ask.call(view, time => {
    draw(time);
    if (last() === 'over' && Date.now() > until) return;
    const place = read();
    if (place) heard(place);
  });
  view.requestAnimationFrame = after;
  return () => {
    if (view.requestAnimationFrame === after) view.requestAnimationFrame = ask;
    for (const type of inputs) view.removeEventListener(type, soon, true);
  };
}

/** The canvas can only be read in the task that drew it, so it is copied to a small one of our own. */
function columnReader(view: View, canvas: HTMLCanvasElement) {
  const copy = view.document.createElement('canvas');
  copy.width = 1;
  copy.height = column.height;
  const context = copy.getContext('2d', { willReadFrequently: true });
  return () => {
    const scale = canvas.width / canvas.clientWidth;
    if (!context || !Number.isFinite(scale)) return undefined;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, 1, column.height);
    context.drawImage(canvas, column.x * scale, column.top * scale, 1, column.height * scale, 0, 0, 1, column.height);
    return readPlace(context.getImageData(0, 0, 1, column.height).data);
  };
}
