// Only initial loading indicators block use. A background job or a hidden
// workspace behind Settings must never keep the active page waiting.
const loading = [
  '.inspector-hint[role="status"]', '.studio-editor-loading',
  '.studio-modules-note[role="status"]', '.panel.muted[role="status"]',
].join(',');

export function untilUsable(view: { ready(): void; abandon(): void }) {
  const main = document.querySelector('.studio-main');
  let frame: number;
  const changes = new MutationObserver(check);
  function check() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const waiting = Array.from(main?.querySelectorAll(loading) ?? []).some(node => !node.closest('[hidden], [inert]'));
      if (waiting) return;
      changes.disconnect();
      view.ready();
    });
  }
  if (main) changes.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'inert', 'role', 'class'] });
  check();
  return () => { changes.disconnect(); cancelAnimationFrame(frame); view.abandon(); };
}
