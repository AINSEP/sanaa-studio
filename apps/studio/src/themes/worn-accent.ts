import { isAccent } from '@jini-ai/theming';

/** The accent the page wears now, when it is written as #rrggbb. A theme may also write it in another colour form. */
export function wornAccent() {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--highlight').trim();
  return isAccent(accent) ? accent : undefined;
}
