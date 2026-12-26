// Reads the prose signatures of the pinned catalogs, such as `{layer?, on?: bool, mode: a|b} → {id}`.
const opening = '{[(';
const closing = '}])';
const fieldName = '(?:"[\\w$.-]+"|[A-Za-z_$][\\w$.-]*)\\??';
const head = new RegExp('^(' + fieldName + '(?:\\s*\\|\\s*' + fieldName + ')*)\\s*([\\s\\S]*)$');
// Anything else after a name means the segment is prose which happened to follow a comma.
const afterName = /^($|[:=([{;—→])/u;

/** Each character with its bracket depth. The inside of a double-quoted string is passed over. */
function* scan(text) {
  let depth = 0;
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      quoted = char !== '"';
      continue;
    }
    quoted = char === '"';
    if (closing.includes(char)) depth--;
    yield { index, char, depth };
    if (opening.includes(char)) depth++;
  }
}

/** The balanced bracket group which starts `text`, or null. */
export function enclosed(text) {
  if (!text || !opening.includes(text[0])) return null;
  for (const { index, char, depth } of scan(text)) {
    if (depth === 0 && closing.includes(char)) return text.slice(0, index + 1);
  }
  return null;
}

function split(text, separator) {
  const parts = [];
  let start = 0;
  for (const { index, char, depth } of scan(text)) {
    if (depth !== 0 || char !== separator) continue;
    parts.push(text.slice(start, index));
    start = index + 1;
  }
  parts.push(text.slice(start));
  return parts;
}

/** The leading type of a field's description; the rest is explanation. */
function leadingType(description) {
  const text = description.replace(/<[^<>]*>/gu, '').replace(/^[|\s]+/u, '');
  const group = '[{'.includes(text[0]) ? enclosed(text) : null;
  if (group) return group + /^[^\s(;]*/u.exec(text.slice(group.length))[0];
  const quoted = /^"[^"]*"\??(?:\s*\|\s*(?:"[^"]*"|[^\s|(;]+))*\??/u.exec(text);
  return (quoted ?? /^[^\s(|;]*(?:\s*\|\s*[^\s(|;]+)*/u.exec(text))[0];
}

// A `?`, a `=default` after the type or the word "default" in the explanation makes a field optional. A `?` inside
// a list or object, as in `[r,g,b,a?]`, is about that part only.
function optional(type, description) {
  const group = enclosed(type);
  const flat = (group ? type.slice(group.length) : type).replace(/\[[^\]]*\]|\{[^}]*\}/gu, '');
  const tail = description.slice(description.indexOf(type) + type.length);
  return /\?|(?:^|[^.])=/u.test(flat) || /^\s*=|\bdefault\b/iu.test(tail);
}

function field(segment) {
  const [, names, rest] = head.exec(segment.trim()) ?? [];
  if (!names || !afterName.test(rest)) return null;
  const alternatives = names.split('|').map(name => name.trim());
  const description = rest.replace(/^:/u, '').trim();
  const type = leadingType(description);
  const plain = alternatives.map(name => name.replace(/["?]/gu, ''));
  return {
    // In `index | indices: [...]` the list is the plural name's.
    name: type.startsWith('[') ? plain.at(-1) : plain[0], names: plain, type, description,
    optional: alternatives.some(name => name.endsWith('?')) || optional(type, description),
  };
}

/** The fields of one `{...}` group, in the order written. */
export function fields(group) {
  return split(group.slice(1, -1), ',').map(field).filter(Boolean);
}

/** The first object of a signature, `''` for one without parameters and null for one which cannot be read. */
export function parameterGroup(signature) {
  const text = signature.trim().replace(/^Params:\s*/u, '');
  if (!text) return '';
  return text.startsWith('{') ? enclosed(text) : null;
}
