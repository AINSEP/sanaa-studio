import assert from 'node:assert/strict';
import test from 'node:test';
import { editorScreen, type EditorView } from '@sanaa/contracts/browser';

type Sent = { type: string; key?: string; code?: string; clientX?: number; clientY?: number; buttons?: number };

/**
 * A one-canvas editor, 1600 by 900 CSS pixels, at (10, 20) in its page. It draws a frame for each request, and what a
 * frame holds can be read only while it is being drawn; `blank` of them come out empty, as an unready one does.
 */
function canvasEditor(blank = 0) {
  const sent: Sent[] = [];
  const pictured: { width: number; height: number }[] = [];
  let drawing = false;
  let frames = 0;
  class Fired { constructor(readonly type: string, init: object) { Object.assign(this, init); } }
  const canvas = {
    clientWidth: 1600, clientHeight: 900,
    focus() {},
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
    dispatchEvent: (event: Sent) => {
      sent.push(event);
      // The editor asks for its next frame through whatever the page has there now.
      view.requestAnimationFrame(() => { frames += 1; });
      return true;
    },
  };
  const readable = () => drawing && frames > blank;
  const pixels = () => Uint8ClampedArray.from({ length: 4000 }, (_value, at) => readable() ? at % 4 === 3 ? 255 : (at * 7) % 251 : 0);
  const copy = {
    width: 0, height: 0,
    getContext: () => ({ clearRect() {}, drawImage() {}, getImageData: () => ({ data: pixels() }) }),
    toBlob: (done: (blob: Blob) => void) => { pictured.push({ width: copy.width, height: copy.height }); done(new Blob(['picture'])); },
  };
  const frame = (draw: (time: number) => void) => {
    setTimeout(() => { drawing = true; draw(0); drawing = false; }, 0);
    return 1;
  };
  const view = { KeyboardEvent: Fired, PointerEvent: Fired, MouseEvent: Fired, document: { createElement: () => copy }, requestAnimationFrame: frame };
  return { sent, pictured, view: view as unknown as EditorView, canvas: canvas as unknown as HTMLCanvasElement, untouched: () => view.requestAnimationFrame === frame };
}
const text = (value: Uint8Array) => Buffer.from(value).toString();

test('a picture is taken from a frame the editor drew, scaled to a size a model sees whole', async () => {
  const editor = canvasEditor(2);
  assert.equal(text(await editorScreen(editor.view, editor.canvas, [])), 'picture');
  assert.deepEqual(editor.pictured, [{ width: 1200, height: 675 }]);
  assert.ok(editor.sent.every(event => event.type === 'mousemove'), 'Looking presses nothing.');
  assert.ok(editor.untouched(), 'The page keeps its own frame requests.');
});

test('keys and clicks are pressed in order, a click at the pixel of the picture it was read from', async () => {
  const editor = canvasEditor();
  await editorScreen(editor.view, editor.canvas, [{ key: 'Enter' }, { x: 600, y: 300 }]);
  const downs = editor.sent.filter(event => event.type === 'keydown' || event.type === 'pointerdown' || event.type === 'pointerup');
  assert.deepEqual(downs.map(event => [event.type, event.key, event.clientX, event.clientY, event.buttons]), [
    ['keydown', 'Enter', undefined, undefined, undefined],
    // 600 and 300 picture pixels are 800 and 400 CSS pixels of the canvas, which starts at (10, 20).
    ['pointerdown', undefined, 810, 420, 1],
    ['pointerup', undefined, 810, 420, 0],
  ]);
});
