import type { ColorScheme, EditorStartupTheme } from '@sanaa/contracts';
import { withCloseAllKey } from './close-all.js';

const appearance = 'prefs.appearance';
const theme = appearance + '.theme';

/** MaterialCraft writes ordinary TOML tables. Retain the rest of the settings even if the editor added fields. */
function setField(text: string, { table, key }: { table: string; key: string }, value: string) {
  const header = new RegExp('^\\[' + table.replaceAll('.', '\\.') + '\\][ \\t]*(?:#.*)?\\r?$', 'm').exec(text);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const line = key + ' = ' + JSON.stringify(value) + eol;
  if (!header) return text + (text ? eol : '') + '[' + table + ']' + eol + line;
  const start = header.index + header[0].length + 1;
  if (start > text.length) return text + eol + line;
  const rest = text.slice(start);
  const next = rest.search(/^\s*\[/m);
  const end = next < 0 ? text.length : start + next;
  const field = new RegExp('^([ \\t]*' + key + '[ \\t]*=[ \\t]*)(?:"[^"\\r\\n]*"|\'[^\'\\r\\n]*\')([ \\t]*(?:#.*)?)$', 'm');
  const body = text.slice(start, end);
  const at = field.exec(body);
  const changed = at ? body.replace(field, (_match, before, after) => before + JSON.stringify(value) + after) : line + body;
  return text.slice(0, start) + changed + text.slice(end);
}

type ParseSettings = (text: string) => Record<string, unknown>;

type Appearance = { mode?: string; theme?: { light?: string; dark?: string } };
function settings(parse: ParseSettings, text: string) {
  return (parse(text).prefs as { appearance?: Appearance } | undefined)?.appearance;
}

function lightTheme(text: string, previous: Appearance['theme']) {
  if (previous?.light === 'craft.pro') return text;
  const light = setField(text, { table: theme, key: 'light' }, 'craft.pro');
  return previous?.dark ? light : setField(light, { table: theme, key: 'dark' }, 'craft.artcraft');
}

function matches(appearance: Appearance | undefined, scheme: ColorScheme) {
  return appearance?.mode === scheme && (scheme === 'dark' || appearance.theme?.light === 'craft.pro');
}

export function createStartupTheme(parse: ParseSettings): EditorStartupTheme {
  return {
    key: 'materialcraft/config.toml',
    legacyKey: 'ui',
    prepare: withCloseAllKey,
    read(raw) {
      const mode = settings(parse, raw ?? '')?.mode;
      if (mode === 'system') return;
      return mode === 'light' ? 'light' : 'dark';
    },
    update(raw, scheme) {
      const text = raw ?? '';
      // A table-like line in a multiline value is not a table header.
      if (/"""|'{3}/.test(text)) return;
      const before = settings(parse, text);
      const mode = before?.mode === scheme ? text : setField(text, { table: appearance, key: 'mode' }, scheme);
      const changed = scheme === 'light' ? lightTheme(mode, before?.theme) : mode;
      if (matches(settings(parse, changed), scheme)) return changed;
    },
  };
}
