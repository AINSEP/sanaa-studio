/*
 * The embedded Craft editors pick files with the `rfd` crate's web dialog: an overlay holding `#rfd-input`. Their page
 * drivers answer it here, so the editor opens the file exactly as if the owner had chosen it.
 */

/** Resolve with the first value `read` gives that is not undefined, or fail with `message` after `ms`. */
export async function until<T>(read: () => T | undefined, message: string, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error(message);
    await pause(50);
  }
}

export const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/** `ask` makes the editor open its picker; `blocked` is the message when it does not answer, after `ms` if given. */
export type FileChoice = { ask: () => void; file: File; blocked: string; ms?: number };

/** Hand `file` to the picker `ask` opens. A picker is never left on screen, and one already open is not answered. */
export async function chooseFile(view: Window & typeof globalThis, { ask, file, blocked, ms }: FileChoice) {
  const picker = () => view.document.getElementById('rfd-input') as HTMLInputElement | null;
  if (picker()) throw new Error(blocked);
  const prototype = view.HTMLInputElement.prototype;
  const click = prototype.click;
  // The editor clicks its own input to show the system picker, which no script can answer.
  prototype.click = function (this: HTMLInputElement) { if (this.id !== 'rfd-input') click.call(this); };
  try {
    ask();
    const input = await until(() => picker() ?? undefined, blocked, ms);
    const files = new view.DataTransfer();
    files.items.add(file);
    input.files = files.files;
    input.dispatchEvent(new view.Event('change'));
    await until(() => picker() ? undefined : true, blocked);
  } finally {
    // Still there means it was not taken: cancelling is how the dialog takes itself down.
    picker()?.dispatchEvent(new view.Event('cancel'));
    prototype.click = click;
  }
}
