import type { CatalogStatus } from './catalog.js';

type Focusable = Pick<HTMLElement, 'focus'>;

export function createModuleMenuFocus(input: {
  last: boolean;
  origin: Element | null;
  entries(modulesOnly: boolean): ArrayLike<Focusable>;
}) {
  let pending = true;
  return {
    cancel() { pending = false; },
    settle(status: CatalogStatus, active: Element | null) {
      if (!pending || status === 'loading') return;
      pending = false;
      if (active !== input.origin) return;
      const modules = input.entries(true);
      const items = modules.length ? modules : input.entries(false);
      items[input.last ? items.length - 1 : 0]?.focus();
    },
  };
}
