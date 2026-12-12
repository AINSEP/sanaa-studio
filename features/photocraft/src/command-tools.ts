import { defineTool, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import { commandIds, commandLabels, commandParams, describeCommandInput, listCommandsInput, type CommandId, type EngineStatus } from '../contracts.js';
import { searchCatalog, type Catalog } from '@sanaa/craft/catalog';
import { listingFor } from './catalog.js';
import type { PhotoEngine } from './ports.js';

type Signal = (context: { signal?: AbortSignal }) => AbortSignal;

/** The typed commands as catalog rows, for an engine that is not ready. */
const typedRows = commandIds.toSorted().map(id => ({ id, label: commandLabels[id], params: '' }));

/** The catalog to list for the running engine: its own version's, else the newest committed one. */
function runningCatalog(status: EngineStatus) {
  return status.ready ? listingFor(status.engine.version) : undefined;
}

function typedId(id: string): CommandId | undefined {
  return Object.hasOwn(commandParams, id) ? id as CommandId : undefined;
}

/** One command's catalog entry, typed schema, or both; `not_found` when neither has it, though it may still run. */
function describe(command: string, catalog: Catalog | undefined) {
  const entry = catalog?.byId.get(command);
  const typed = typedId(command);
  const schema = typed ? z.toJSONSchema(commandParams[typed], { io: 'input' }) : null;
  if (entry) return { id: command, label: entry.label, params: entry.params, version: catalog?.version ?? null, typed: schema };
  if (typed) return { id: command, label: commandLabels[typed], params: null, version: null, typed: schema };
  throw new Refusal('not_found', 'Sanaa\'s command list has no PhotoCraft command ' + command + '. Search with photo.list_commands; '
    + 'photo.run_command still sends any ID to PhotoCraft, which refuses IDs it does not know.');
}

/** `photo.list_commands` and `photo.describe_command`: a searchable, paged view of the running engine's catalog. */
export function commandTools(engine: PhotoEngine, signalOf: Signal) {
  return [
    defineTool({ id: 'photo.list_commands', risk: 'read',
      description: 'Search PhotoCraft\'s commands, one page at a time, and see whether the engine is ready.',
      usageNotes: 'Every word of query must appear in a command\'s ID or label. Pass next back as cursor for the following page. '
        + 'Every listed command can run through photo.run_command; catalog names the PhotoCraft version listed, which can be older '
        + 'than the running engine. photo.describe_command shows a command\'s parameters.',
      input: listCommandsInput, example: { query: 'blur', limit: 20 }, run: async (input, context) => {
        const status = await engine.status(signalOf(context));
        const catalog = runningCatalog(status);
        const { rows, next } = searchCatalog(catalog?.commands ?? typedRows, input);
        return { status, catalog: catalog?.version ?? null, commands: rows.map(({ id, label }) => ({ id, label })), next };
      } }),
    defineTool({ id: 'photo.describe_command', risk: 'read',
      description: 'Describe one PhotoCraft command: its parameters as PhotoCraft documents them.',
      usageNotes: 'Pass a command ID from photo.list_commands as command. Typed commands also return a JSON Schema for {command, params}; run any other command through steps.',
      input: describeCommandInput, example: { command: 'filter.blur.gaussianBlur' }, run: async (input, context) => {
        return describe(input.command, runningCatalog(await engine.status(signalOf(context))));
      } }),
  ];
}
