import { defineTool, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import { commandIds, commandLabels, commandParams, describeCommandInput, listCommandsInput, type CommandId, type EngineStatus } from '../contracts.js';
import { catalogFor, searchCatalog, type Catalog, type CatalogEntry } from './catalog.js';
import type { PhotoEngine } from './ports.js';

type Signal = (context: { signal?: AbortSignal }) => AbortSignal;

/** The typed commands as catalog rows, for an engine that is not ready or whose version Sanaa has not reviewed. */
const typedRows: readonly CatalogEntry[] = commandIds.toSorted().map(id => ({ id, label: commandLabels[id], params: '', allowed: true }));

/** The catalog of the running engine, when it is ready and Sanaa has reviewed its version. */
function runningCatalog(status: EngineStatus) {
  return status.ready ? catalogFor(status.engine.version) : undefined;
}

function typedId(id: string): CommandId | undefined {
  return Object.hasOwn(commandParams, id) ? id as CommandId : undefined;
}

/** One command's catalog entry, typed schema, or both; refused when the running catalog and the typed list lack it. */
function describe(id: string, catalog: Catalog | undefined) {
  const entry = catalog?.byId.get(id);
  const typed = typedId(id);
  const schema = typed ? z.toJSONSchema(commandParams[typed], { io: 'input' }) : null;
  if (entry) return { id, label: entry.label, allowed: entry.allowed, reason: entry.reason ?? null, params: entry.params, version: catalog?.version ?? null, typed: schema };
  if (typed) return { id, label: commandLabels[typed], allowed: true, reason: null, params: null, version: null, typed: schema };
  throw new Refusal('not_found', 'No PhotoCraft command has the ID ' + id + '. Search with photo.list_commands.');
}

/** `photo.list_commands` and `photo.describe_command`: a searchable, paged view of the running engine's catalog. */
export function commandTools(engine: PhotoEngine, signalOf: Signal) {
  return [
    defineTool({ id: 'photo.list_commands', risk: 'read',
      description: 'Search the PhotoCraft commands photo.run_command accepts, one page at a time, and see whether the engine is ready.',
      usageNotes: 'Every word of query must appear in a command\'s ID or label. Pass next back as cursor for the following page. '
        + 'Commands with allowed: false are refused; photo.describe_command shows why, and the parameters of the others.',
      input: listCommandsInput, example: { query: 'blur', limit: 20 }, run: async (input, context) => {
        const status = await engine.status(signalOf(context));
        const { rows, next } = searchCatalog(runningCatalog(status)?.commands ?? typedRows, input);
        return { status, commands: rows.map(({ id, label, allowed }) => ({ id, label, allowed })), next };
      } }),
    defineTool({ id: 'photo.describe_command', risk: 'read',
      description: 'Describe one PhotoCraft command: its parameters as PhotoCraft documents them, and whether photo.run_command accepts it.',
      usageNotes: 'Typed commands also return a JSON Schema for {command, params}; run any other allowed command through steps.',
      input: describeCommandInput, example: { id: 'filter.blur.gaussianBlur' }, run: async (input, context) => {
        return describe(input.id, runningCatalog(await engine.status(signalOf(context))));
      } }),
  ];
}
