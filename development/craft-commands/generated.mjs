// Inputs for the commands without a reviewed recipe, made from the pinned catalog's signature alone.
import { parameterGroup } from './signature.mjs';
import { numberFor, objectFor, valueFor } from './values.mjs';

const schemaType = schema =>
  [schema.type].flat().find(value => value !== 'null') ?? (schema.properties ? 'object' : undefined);

const schemaKinds = {
  object: (schema, _name, context) => schemaObject(schema, context),
  array: (schema, name, context) => schemaList(schema, name, context),
  integer: (schema, name, context) => schemaNumber(schema, name, context),
  number: (schema, name, context) => schemaNumber(schema, name, context),
  boolean: () => true,
};

/** A value for a JSON Schema, which some catalogs give in place of prose. Only required properties are filled. */
function fromSchema(schema, name, context) {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  const choice = schema.oneOf?.[0] ?? schema.anyOf?.[0];
  if (choice) return fromSchema(choice, name, context);
  const make = schemaKinds[schemaType(schema)];
  return make ? make(schema, name, context) : valueFor({ name, type: '', description: schema.description ?? '' }, context);
}

function schemaObject(schema, context) {
  return Object.fromEntries((schema.required ?? []).map(name => [name, fromSchema(schema.properties?.[name] ?? {}, name, context)]));
}

function schemaList(schema, name, context) {
  const element = fromSchema(schema.items ?? {}, name.replace(/(?<=.)s$/u, ''), context);
  return Array.from({ length: schema.minItems ?? 1 }, () => element);
}

function schemaNumber(schema, name, context) {
  const value = numberFor(name, context);
  const least = schema.minimum ?? (schema.exclusiveMinimum === undefined ? value : schema.exclusiveMinimum + 1);
  return Math.min(Math.max(value, least), schema.maximum ?? Infinity);
}

/** Whether a catalog signature can be turned into an input. One which cannot is sent `{}`. */
export function readable(signature) {
  return typeof signature !== 'string' || parameterGroup(signature) !== null;
}

/**
 * `context` is {command, ids, paths: {input, output}, folders: {input}, relative}. The same signature and context
 * always give the same input.
 */
export function generate(signature, context) {
  if (signature && typeof signature === 'object') return fromSchema(signature, '', context) ?? {};
  const group = parameterGroup(signature ?? '');
  return group ? objectFor(group, { ...context, hint: signature ?? '' }) : {};
}

const idKey = name => name.replace(/(?<=.)(?:Ids?|_ids?)$/u, '').replace(/(?<=.)s$/u, '').toLowerCase();

function collect(value, { ids, key, depth }) {
  if (depth > 3 || value === null || value === undefined) return;
  if (Array.isArray(value)) return collect(value[0], { ids, key, depth });
  if (typeof value !== 'object') {
    ids[key] ??= value;
    return;
  }
  for (const [name, child] of Object.entries(value)) {
    if (name === 'id' && typeof child !== 'object') ids.id ??= child;
    collect(child, { ids, key: name === 'id' ? key : idKey(name), depth: depth + 1 });
  }
}

/** The identifiers a setup's last reply reported, by kind. A bare number is the opened document's or item's ID. */
export function replyIds(reply) {
  if (typeof reply === 'number') return { id: reply };
  const ids = {};
  if (reply && typeof reply === 'object') collect(reply, { ids, key: 'id', depth: 0 });
  return ids;
}

/** The recipe for one command without a reviewed one, on the engine's ordinary open document. */
export function generatedRecipe(command, signature, { setup, ids = replyIds, relativePaths = false }) {
  return {
    generated: true,
    setup,
    params: ({ setup: reply, session }) => generate(signature, {
      command, ids: ids(reply), paths: { input: {}, ...session.paths }, folders: session.folders, relative: relativePaths,
    }),
  };
}
