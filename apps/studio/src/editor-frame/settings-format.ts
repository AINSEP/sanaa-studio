import { applyEdits, modify } from 'jsonc-parser';

/** Splice the setting into a Craft editor's JSON without reformatting the rest of its saved state. */
export function editEditorJson(text: string, path: string[], value: string) {
  return applyEdits(text, modify(text, path, value, {}));
}
