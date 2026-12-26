import { defineTool, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import { commandIds, commandLabels, commandParams, describeCommandInput, listCommandsInput, type CommandId, type EngineStatus } from '../contracts.js';
import { bestCommands, closestIds, listRow, searchCatalog, type Catalog, type CatalogEntry } from '@sanaa/craft/catalog';
import { listingFor } from './catalog.js';
import type { PhotoEngine } from './ports.js';

type Signal = (context: { signal?: AbortSignal }) => AbortSignal;

/** The typed commands as catalog rows, for an engine that is not ready. */
const typedRows: CatalogEntry[] = commandIds.toSorted().map(id => ({ id, label: commandLabels[id], params: '' }));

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
  if (entry) {
    const { label, params, unavailable } = entry;
    return { id: command, label, params, ...(unavailable ? { unavailable } : {}), version: catalog?.version ?? null, typed: schema };
  }
  if (typed) return { id: command, label: commandLabels[typed], params: null, version: null, typed: schema };
  throw new Refusal('not_found', 'Sanaa\'s command list has no PhotoCraft command ' + command + '.' + closestIds(catalog?.commands ?? typedRows, command)
    + ' Search with photo.list_commands; photo.run_command still sends any ID to PhotoCraft, which refuses IDs it does not know.');
}

/** `photo.list_commands` and `photo.describe_command`: a searchable, paged view of the running engine's catalog. */
export function commandTools(engine: PhotoEngine, signalOf: Signal) {
  return [
    defineTool({ id: 'photo.list_commands', risk: 'read',
      description: 'Search and paginate PhotoCraft\'s available commands and report whether the PhotoCraft engine is ready.\nUse when: Discovering PhotoCraft command IDs by keyword or checking engine readiness before calling photo.describe_command or photo.run_command.\nDon\'t use when: Reading the parameter schema or documentation of a known command ID — use photo.describe_command instead; or running a command on an image — use photo.run_command instead.\nArguments: query (optional string up to 100 chars; words describing the command or task), cursor (optional next value from a previous page, up to 128 chars), limit (optional integer 1–50, default 50).\nReturns: Object with status (PhotoCraft engine readiness/info), catalog (listed catalog version string, or null when falling back to built-in typed commands), commands (array of { id, label }: the exact word match, every space-separated word of query in the ID or label, ignoring case, in ID order), next (cursor string for the next page, or null), and on a first page with a query best (up to 5 { id, label, params }, ranked by relevance over ID, label and parameter docs; a match need not hold every word) and note when commands is empty: best holds the closest commands, or is absent when none is close.\nSide effects: None; read-only catalog search and engine status check.\nFails when: invalid_input if query exceeds 100 chars, cursor exceeds 128 chars, or limit is outside 1–50.\nExample requests: "what blur commands does PhotoCraft have?"; "list available PhotoCraft commands and check if the engine is ready".',
      keywords: ['photocraft commands', 'search photo filters', 'list image operations', 'engine status'],
      usageNotes: 'commands is the exact word match: every word of query appears in the ID or label. best is ranked, carries params (long ones are cut; photo.describe_command has all of them) and '
        + 'can answer when commands is empty. Pass next back as cursor for the following page (later pages have no best). '
        + 'Every listed command can run through photo.run_command; catalog names the PhotoCraft version listed, which can be older '
        + 'than the running engine. photo.describe_command shows a command\'s parameters.',
      input: listCommandsInput, example: { query: 'blur', limit: 20 }, run: async (input, context) => {
        const status = await engine.status(signalOf(context));
        const catalog = runningCatalog(status);
        const listed = catalog?.commands ?? typedRows;
        const { rows, next } = searchCatalog(listed, input);
        const commands = rows.map(listRow);
        return { status, catalog: catalog?.version ?? null, ...bestCommands(listed, input, { matched: commands.length, describe: 'photo.describe_command' }), commands, next };
      } }),
    defineTool({ id: 'photo.describe_command', risk: 'read',
      description: 'Read the parameter documentation and optional typed JSON Schema for one PhotoCraft command.\nUse when: Inspecting what parameters a PhotoCraft command expects before invoking it with photo.run_command.\nDon\'t use when: Searching or browsing available command IDs — use photo.list_commands instead; or executing the command on a photo — use photo.run_command instead.\nArguments: command (required non-empty PhotoCraft command ID string, up to 128 chars, typically obtained from photo.list_commands).\nReturns: Object with id, label, params (catalog parameter documentation string, or null), version (catalog version string, or null), and typed (JSON Schema object for typed commands, or null for catalog-only commands).\nSide effects: None; read-only lookup against the running engine\'s catalog and typed command definitions.\nFails when: not_found if command is in neither the running catalog nor Sanaa\'s typed PhotoCraft command list; invalid_input if command is empty or exceeds 128 chars.\nExample requests: "what parameters does gaussianBlur take in PhotoCraft?"; "show how to call this PhotoCraft command".',
      keywords: ['photocraft command help', 'photo command parameters', 'describe photo filter', 'command schema'],
      usageNotes: 'Pass a command ID from photo.list_commands as command. Typed commands also return a JSON Schema for {command, params}; run any other command through steps.',
      input: describeCommandInput, example: { command: 'filter.blur.gaussianBlur' }, run: async (input, context) => {
        return describe(input.command, runningCatalog(await engine.status(signalOf(context))));
      } }),
  ];
}
