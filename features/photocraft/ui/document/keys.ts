/** Key presses sent to PhotoCraft's canvas, as the page has no other way in. */
export type Keys = ReturnType<typeof createKeys>;
type Press = { key: string; code: string; command?: boolean };

export const shortcuts = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
  close: { key: 'w', code: 'KeyW', command: true },
  /** Answers the "Unsaved changes" dialog with Don't Save. */
  discard: { key: 'd', code: 'KeyD' },
} as const satisfies Record<string, Press>;

export function createKeys(view: Window & typeof globalThis) {
  const apple = /Mac|iPhone|iPad/.test(view.navigator.platform);
  return {
    press(canvas: HTMLElement, { key, code, command = false }: Press) {
      canvas.focus();
      const init = { key, code, bubbles: true, cancelable: true, metaKey: command && apple, ctrlKey: command && !apple };
      canvas.dispatchEvent(new view.KeyboardEvent('keydown', init));
      canvas.dispatchEvent(new view.KeyboardEvent('keyup', init));
    },
  };
}
