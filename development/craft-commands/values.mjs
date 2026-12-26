// A deterministic value for one required field, from its declared type and then from its name.
import { join } from 'node:path';
import { enclosed, fields } from './signature.mjs';

export const colour = '#3159a2';
export const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const colourName = /colou?r|foreground|background|^fill$|hex/iu;
const pathName = /paths?$|^path|^file$|^output$|folder|^dir$|Dir$|appimage|data_home/iu;
const idName = /^ids?$|[a-z]Ids?$|_ids?$|^(?:layer|clip|track|node|item|comp|shape|symbol|element|bin|line|doc|slot|bone|effect|mask|object|slide|artboard|library|component|collection|sequence|page|story)s?$/u;
const flagName = /^(?:on|enabled|visible|locked|all|confirm|stop|reset|loop)$|^is[A-Z]/u;
const writing = /(?:^|[._])(?:export|save|render|write|record|package|dump|snapshot|capture)/iu;
const writtenPath = /\b(?:to write|written|output|destination)\b/iu;
// `path|prop` names a property inside the document, not a file.
const propertyPath = /\bpath\??\s*\|\s*prop\b/u;
// A new document or book is written to the path it is given.
const creating = /\.new$/u;
// Words which name a type even when another alternative follows, as in `n|name`.
const unionTypes = new Set(['n', 'int', 'integer', 'number', 'u32', 'f32', 'f64', 'id', 'uid', 'binId', 'str', 'string', 'bool', 'index', 'json', 'ticks', 'samples']);
// `1..16` and `1-based` are ranges, not words to send.
const range = /^-?\d+(?:\.\.|-based)/u;
const numeric = /^-?\d+(?:\.\d+)?$/u;
const hexAlternative = /^"?#r+g+b+/iu;
// The two ends of a line must differ.
const ends = { from: 4, start: 4, to: 28, end: 28 };
const numbers = [
  [/^(?:index|from|to|frame|time|start|offset|position|at|t|ts|in|seed|subpath|anchor)$/iu, 0],
  [/^c[xy]$/iu, 16], [/^[xy]0$/iu, 0], [/^[xy][12]$/iu, 32], [/^(?:first|last|knot|r|c)$/iu, 0], [/^(?:factor|delta)$/iu, 1],
  [/^distance$/iu, 4], [/width|height|^[wh]$/iu, 64], [/size/iu, 16], [/^s?[xy]$/iu, 16], [/^(?:numerator|denominator)$/iu, 4], [/^d[xy]$|radius/iu, 4], [/fps|rate/iu, 12],
  [/^(?:cols|rows|count|n|copies|steps|sides)$/iu, 2], [/angle|rotation|degrees/iu, 45],
  [/duration|^end$|length|seconds|^ms$|amount|opacity|strength|scale|value|level|gain|percent/iu, 1],
];
const lists = {
  points: () => [[0, 0], [32, 32]], anchors: () => [[0, 0]], rect: () => [0, 0, 32, 32], bounds: () => [0, 0, 32, 32],
  point: () => [16, 16], values: () => [0], commands: () => [], matrix: () => [1, 0, 0, 1, 0, 0],
};
const singular = name => name.replace(/(?<=.)s$/u, '');

export function idFor(name, { ids }) {
  const key = singular(name.replace(/(?<=.)(?:Ids?|_ids?)$/u, '')).toLowerCase();
  const own = ids[key === 'ids' ? 'id' : key];
  return own ?? (['id', 'ids', 'doc'].includes(key) ? ids.id : undefined) ?? 1;
}

export function numberFor(name, context) {
  if (idName.test(name)) return idFor(name, context);
  return numbers.find(([pattern]) => pattern.test(name))?.[1] ?? 1;
}

// The hint is the whole signature: its closing explanation may name the file type, as in "as a .xyz file".
function extension({ command, hint = '' }, description) {
  return /\.([a-z][a-z0-9]{1,7})\b/u.exec(description)?.[1]
    ?? /(?<=\s)\.([a-z][a-z0-9]{1,7})\b/u.exec(hint)?.[1]
    ?? /(png|jpe?g|svg|pdf|mp4|gif|wav|ogg|json|psd|csv|txt|xml|midi)/iu.exec(command)?.[1].toLowerCase();
}

const folderName = /folder|dir$/iu;

function folderPath(writes, { paths, folders, relative }) {
  if (relative) return '.';
  return writes ? paths.output : folders.input;
}

function newPath(kind, { paths, relative }) {
  return relative ? 'generated.' + kind : join(paths.output, 'generated.' + kind);
}

// A staged medium of the wanted kind, else the first one; an engine without media gets a name which is not there.
function mediumPath(wanted, { paths, folders, relative }) {
  const media = Object.entries(paths.input);
  const found = media.find(([file]) => file.endsWith('.' + wanted)) ?? media[0];
  if (found) return found[relative ? 0 : 1];
  const file = 'generated.' + (wanted ?? 'png');
  return relative ? file : join(folders.input, file);
}

/** A path the job may use: a generated medium to read, or a new name in the job's output folder to write. */
export function pathFor({ name, description }, context) {
  const writes = name === 'output' || writing.test(context.command) || creating.test(context.command)
    || writtenPath.test(description);
  if (folderName.test(name)) return folderPath(writes, context);
  const wanted = extension(context, description);
  return writes ? newPath(wanted ?? 'png', context) : mediumPath(wanted, context);
}

const types = [
  [/^(?:bool|boolean|true)$/u, () => true],
  [/^false$/u, () => false],
  [/^-?\d+(?:\.\d+)?$/u, field => Number(field.word)],
  [/^-?\d+(?:\.\d+)?\.\./u, field => Number(field.word.split('..')[0])],
  [/^(?:n|int|integer|number|float|[uif]\d+)$/u, (field, context) => numberFor(field.name, context)],
  [/^(?:ticks|char|index|indices)$/u, () => 0],
  [/^%$/u, () => 100],
  [/^(?:id|uid|binId|ids)$/u, (field, context) => idFor(field.name, context)],
  [/^(?:str|string|text)$/u, (field, context) => textFor(field, context)],
  [/^(?:json|object)$/u, () => ({})],
  [/^base64$/u, () => pixel],
  [/^path…?$/u, (field, context) => pathOrId(field, context)],
  [/^(?:pt|px|deg)$/u, (field, context) => numberFor(field.name, context)],
  [/^\d+-based$/u, () => 1],
  [/^rect$/u, field => field.name === 'to' ? [0, 0, 64, 64] : lists.rect()],
  [/^HH:MM:SS[:;]FF$/u, () => '00:00:00:00'],
  [/^\.\w+ file$/u, (field, context) => pathFor(field, context)],
  [/^(?:int|n|[uif]\d+)\[\d+\]$/u, field => Array(Number(/\[(\d+)\]/u.exec(field.word)[1])).fill(0)],
  [/^(?:label_or_hex|hex)$/iu, () => colour],
  // "colour" also opens descriptions such as "colour group", so it is a type only on a colour field.
  [/^colou?r$/iu, field => colourName.test(field.name) ? colour : undefined],
];

// `id: path` and `effect: path sublayer id` name a vector path inside the document, not a file.
function pathOrId(field, context) {
  if (/^path index\b/iu.test(field.description)) return 0;
  const inDocument = idName.test(field.name) || /^path (?:sublayer )?ids?\b/iu.test(field.description);
  return inDocument ? idFor(field.name, context) : pathFor(field, context);
}

// A field declared as text is not given a number for its name, as `from: str` would be.
function textFor(field, context) {
  const value = byName(field, context);
  return typeof value === 'number' && !idName.test(field.name) ? 'Generated' : value;
}

function byType(field, context) {
  return types.find(([pattern]) => pattern.test(field.word))?.[1](field, context);
}

function pathsFor(field, context) {
  if (field.name === 'path' && propertyPath.test(context.hint ?? '')) return 'transform/opacity';
  const path = pathFor(field, context);
  return field.name.endsWith('s') && !folderName.test(field.name) ? [path] : path;
}

function idsFor({ name }, context) {
  const id = idFor(name, context);
  return name.endsWith('s') ? [id] : id;
}

// A source is a file, a text or, most often, another item's identifier. Its explanation says which.
function sourceFor(field, context) {
  if (/\b(?:path|file)\b/iu.test(field.description)) return pathFor(field, context);
  return /\btext\b/iu.test(field.description) ? 'Generated' : idFor(field.name, context);
}

const renaming = /rename/iu;

// The first rule whose test matches the field's name gives the value.
const named = [
  [name => name === 'd', () => 'M 4 4 L 28 4 L 28 28'],
  [name => name === 'subpath', () => 0],
  [name => name === 'easing', () => 'Linear'],
  [name => colourName.test(name), () => colour],
  [name => name === 'source', sourceFor],
  [name => name === 'channel', () => 'baseColor'],
  [name => pathName.test(name), pathsFor],
  [name => /^data$|base64/iu.test(name), () => pixel],
  [name => Object.hasOwn(lists, name), ({ name }) => lists[name]()],
  [name => idName.test(name), idsFor],
  [name => flagName.test(name), () => true],
  [name => numbers.some(([pattern]) => pattern.test(name)), ({ name }, context) => numberFor(name, context)],
];

function byName(field, context) {
  const rule = named.find(([matches]) => matches(field.name));
  return rule ? rule[1](field, context) : 'Generated';
}

function nestedList(inner) {
  if (!/x\s*,\s*y/u.test(inner)) return [[0, 0]];
  return /[×x]\s*4/u.test(inner) ? [[0, 0], [32, 0], [32, 32], [0, 32]] : [[0, 0], [32, 32]];
}

function listFor(field, context) {
  const inner = enclosed(field.type).slice(1, -1).trim();
  const brace = inner.indexOf('{');
  if (field.name === 'matrix') return lists.matrix();
  if (brace >= 0) return [objectFor(enclosed(inner.slice(brace)) ?? '{}', context)];
  if (inner.startsWith('[')) return nestedList(inner);
  if (field.name === 'indices' || /\bindices\b/u.test(inner)) return [0];
  const written = inner.split(',').map(part => part.trim());
  if (written.every(part => numeric.test(part))) return written.map(Number);
  if (written.join() === 'x,y' && Object.hasOwn(ends, field.name)) return [ends[field.name], ends[field.name]];
  const parts = inner.split(',').map(part => part.replace(/[….?]|×\d+/gu, '').trim()).filter(Boolean);
  if (parts.length === 4) return [0, 0, 32, 32];
  if (parts.length > 1) return parts.map(name => valueFor({ name, type: '', description: '' }, context));
  return [valueFor({ ...field, name: singular(field.name), type: parts[0] ?? '' }, context)].flat();
}

// `a|b` is a choice of values. `n|name` and `name|index` instead say which types a value may have.
function isChoice(alternatives, word) {
  if (alternatives.length < 2 || unionTypes.has(word) || range.test(word)) return false;
  return !(word === 'name' && alternatives.some(part => part === 'index' || part === 'id'));
}

function scalarFor(field, context) {
  const alternatives = field.type.replace(/\?/gu, '').split('|').map(part => part.trim()).filter(Boolean);
  const first = alternatives[0] ?? '';
  const word = first.replace(/"/gu, '');
  if (alternatives.some(part => hexAlternative.test(part))) return colour;
  if (isChoice(alternatives, word)) return numeric.test(word) ? Number(word) : word;
  // What a rename goes "to" is the new name, not a position.
  if (field.name === 'to' && renaming.test(context.command) && !field.type) return 'Renamed';
  const typed = byType({ ...field, word }, context);
  if (typed !== undefined) return typed;
  return first.startsWith('"') ? word : byName(field, context);
}

export function valueFor(field, context) {
  if (field.type.startsWith('{')) return objectFor(enclosed(field.type) ?? '{}', context);
  if (field.type.startsWith('[') && enclosed(field.type)) return listFor(field, context);
  return scalarFor(field, context);
}

/** Only the required fields of one `{...}` group. */
export function objectFor(group, context) {
  return Object.fromEntries(fields(group).filter(field => !field.optional).map(field => [field.name, valueFor(field, context)]));
}
