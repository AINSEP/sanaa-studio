/*
 * MaterialCraft's Close all has no shortcut of its own, and a reload needs it to find out whether any package has
 * unsaved changes. Its settings take shortcut overrides, so Studio gives it one before the editor starts.
 */

const command = 'ui.closeAll';
const given = 'Ctrl+Alt+Shift+K';
const set = /^[ \t]*"ui\.closeAll"[ \t]*=[ \t]*"([^"\r\n]*)"/m;
const table = /^\[shortcutOverrides\][ \t]*(?:#.*)?$/m;

/** The settings with a shortcut for Close all. One the owner chose stays. */
export function withCloseAllKey(raw: string | null) {
  const text = raw ?? '';
  // A table-like line in a multiline value is not a table header.
  if (set.test(text) || /"""|'{3}/.test(text)) return raw;
  const line = '"' + command + '" = "' + given + '"';
  const header = table.exec(text);
  if (!header) return text + (text && !text.endsWith('\n') ? '\n' : '') + '[shortcutOverrides]\n' + line + '\n';
  const at = header.index + header[0].length;
  return text.slice(0, at) + '\n' + line + text.slice(at);
}

/** The key press that runs Close all, or nothing when the settings give none Studio can type. */
export function closeAllKey(raw: string | null) {
  const parts = set.exec(raw ?? '')?.[1]?.split('+') ?? [];
  const letter = parts.pop();
  if (!letter || !/^[A-Z]$/i.test(letter) || !parts.every(part => ['Ctrl', 'Cmd', 'Alt', 'Shift'].includes(part))) return undefined;
  return {
    key: parts.includes('Shift') ? letter.toUpperCase() : letter.toLowerCase(), code: 'Key' + letter.toUpperCase(),
    command: parts.includes('Ctrl') || parts.includes('Cmd'), alt: parts.includes('Alt'), shift: parts.includes('Shift'),
  };
}
