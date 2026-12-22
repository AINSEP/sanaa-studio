/**
 * Keep the owner's pointer and keyboard off the editor while a document is being swapped, so nothing lands on it half
 * way. Sanaa's own key presses are not trusted events and pass.
 */
export function shield(view: Window & typeof globalThis) {
  const cover = view.document.createElement('div');
  cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:progress';
  view.document.body.append(cover);
  const swallow = (event: Event) => {
    if (!event.isTrusted) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  };
  const types = ['keydown', 'keyup', 'keypress', 'paste'] as const;
  for (const type of types) view.addEventListener(type, swallow, true);
  return () => {
    cover.remove();
    for (const type of types) view.removeEventListener(type, swallow, true);
  };
}
