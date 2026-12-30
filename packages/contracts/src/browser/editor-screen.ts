import type { EditorInput } from '../editor-document.js';
import { type EditorView, type KeyPress, pressKey } from './editor-page.js';
import { pause, until } from './rfd-chooser.js';

/*
 * An editor that is one canvas draws its own boxes, so its page says nothing about them. These picture the whole canvas
 * and press on it, so that whoever drives the editor can read a box and answer it.
 */

/** A picture is kept small enough for a model to see it unscaled: clicks are given in its pixels. */
const largest = { side: 1200, pixels: 1_100_000 };
/** Time for the editor to take one press before the next, and to draw after the last. */
const pressGapMs = 100;
const settleMs = 500;
const drawMs = 5_000;

/** Press `inputs` on the editor's canvas, then give a PNG picture of what it shows. */
export async function editorScreen(view: EditorView, canvas: HTMLCanvasElement, inputs: readonly EditorInput[]) {
  for (const input of inputs) {
    if ('key' in input) pressKey(view, canvas, keyPress(input.key));
    else await click(view, canvas, input);
    await pause(pressGapMs);
  }
  if (inputs.length) await pause(settleMs);
  return canvasPicture(view, canvas);
}

function keyPress(key: string): KeyPress {
  if (key === 'Space') return { key: ' ', code: 'Space' };
  if (/^[a-z]$/.test(key)) return { key, code: 'Key' + key.toUpperCase() };
  return { key, code: /^[0-9]$/.test(key) ? 'Digit' + key : key };
}

/** Picture pixels per CSS pixel of the canvas. */
const scaleOf = ({ clientWidth, clientHeight }: HTMLCanvasElement) =>
  Math.min(1, largest.side / Math.max(clientWidth, clientHeight), Math.sqrt(largest.pixels / (clientWidth * clientHeight)));

/** A pointer or mouse event at a point given in CSS pixels of the canvas. */
function point(view: EditorView, canvas: HTMLCanvasElement, { type, x, y, buttons = 0 }: { type: string; x: number; y: number; buttons?: number }) {
  const box = canvas.getBoundingClientRect();
  const init = { clientX: box.left + x, clientY: box.top + y, button: 0, buttons, bubbles: true, cancelable: true };
  const pointer = type.startsWith('pointer');
  canvas.dispatchEvent(pointer ? new view.PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true })
    : new view.MouseEvent(type, init));
}

/** The move comes first, on its own frame, as the editor needs to know what is under the pointer before it is pressed. */
async function click(view: EditorView, canvas: HTMLCanvasElement, at: { x: number; y: number }) {
  const scale = scaleOf(canvas);
  const spot = { x: at.x / scale, y: at.y / scale };
  canvas.focus();
  for (const type of ['pointermove', 'mousemove']) point(view, canvas, { type, ...spot });
  await pause(pressGapMs);
  point(view, canvas, { type: 'pointerdown', ...spot, buttons: 1 });
  await pause(pressGapMs);
  point(view, canvas, { type: 'pointerup', ...spot });
}

/**
 * A WebGL or WebGPU canvas can only be read in the task that drew it, so it is copied right after a frame of the
 * editor's own, which a pointer move in its corner asks it for.
 */
async function canvasPicture(view: EditorView, canvas: HTMLCanvasElement) {
  const scale = scaleOf(canvas);
  const copy = view.document.createElement('canvas');
  copy.width = Math.round(canvas.clientWidth * scale);
  copy.height = Math.round(canvas.clientHeight * scale);
  const context = copy.getContext('2d', { willReadFrequently: true });
  if (!context || !copy.width || !copy.height) throw new Error('The editor\'s screen could not be pictured.');
  let taken = false;
  const grab = () => {
    context.clearRect(0, 0, copy.width, copy.height);
    context.drawImage(canvas, 0, 0, copy.width, copy.height);
    return drawn(context.getImageData(0, 0, copy.width, copy.height).data);
  };
  const ask = view.requestAnimationFrame;
  const after: EditorView['requestAnimationFrame'] = draw => ask.call(view, time => {
    draw(time);
    taken ||= grab();
  });
  view.requestAnimationFrame = after;
  try {
    await until(() => {
      if (taken) return true;
      point(view, canvas, { type: 'mousemove', x: 1, y: 1 });
      return undefined;
    }, 'The editor\'s screen could not be pictured.', drawMs);
  } finally {
    if (view.requestAnimationFrame === after) view.requestAnimationFrame = ask;
  }
  const picture = await new Promise<Blob | null>(resolve => { copy.toBlob(resolve, 'image/png'); });
  if (!picture) throw new Error('The editor\'s screen could not be pictured.');
  return new Uint8Array(await picture.arrayBuffer());
}

/**
 * Whether a frame was read at all: one that was not is transparent or one flat colour, which no editor screen is. A
 * sample of its RGBA values is enough to tell.
 */
function drawn(pixels: ArrayLike<number>) {
  const stride = 4 * 97;
  for (let at = stride; at < pixels.length; at += stride) {
    if (pixels[at + 3] !== 0 && [0, 1, 2].some(channel => pixels[at + channel] !== pixels[channel])) return true;
  }
  return false;
}
