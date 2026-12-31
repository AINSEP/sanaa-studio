import { CommandRefusal, COMMAND_SURFACE_GUIDANCE, createMcpHttpHandler, META_TOOLS } from '@jini-ai/mcp';
import { createCommandSurface } from '@jini-ai/mcp/zod';
import { studioLimits } from '@sanaa/contracts';
import { randomUUID } from 'node:crypto';
import { boundedPreview, chatMcp, toolResultPreview, type McpOperations, type McpRun } from '../../http/chat-mcp.js';
import { appVersion } from '../../version.js';
import type { ToolSurface } from '../../wiring.js';

export const commandGuidance = COMMAND_SURFACE_GUIDANCE
  + ' Between background job checks, use wait_for instead of shell sleep. Follow poll_after_seconds when supplied.'
  + ' When a tool needs fresh UUIDs or stable request or result IDs, call studio.ids.new with the number of IDs needed.'
  + ' Use a different ID for each new item and keep those IDs on retry. Look up existing items in Studio.'
  + ' For manual editing in PhotoCraft, PdfCraft, DesignCraft, MaterialCraft, TextureCraft, DeckCraft, FilmCraft,'
  + ' EffectCraft, SoundCraft, LightCraft, FigCraft and VectorCraft, explain how to open and save the file in Studio.'
  + ' In Library, click the file, then in Controls choose Open in PhotoCraft (or Open in followed by the compatible editor name).'
  + ' From inside the editor, use the Library menu, choose Open from Library and select the file.'
  + ' To keep the edit in Studio, use the Library menu and choose Save to Library.'
  + ' Only describe export to JPEG or another format when the person wants an exported copy.'
  + ' If an editing capability is missing, check get_page_context for installableModules. An entry marked install to use '
  + 'gives the name, purpose and download size. Call modules.engine.install and follow modules.engine.job.get.';
export type CommandCaller = McpRun | { readonly kind: 'external-agent' };

/** The command revision follows the tool surface revision, so Jini rebinds the catalog whenever a batch attaches or detaches. */
export function bindCommands(host: McpOperations & { tools: ToolSurface }) {
  const list = () => [...host.tools.tools.values()].map(tool => ({ ...tool, readOnly: tool.risk === 'read' }));
  return createCommandSurface<CommandCaller, ReturnType<typeof list>[number]>({
    includeWaitTool: true,
    commands: { revision: host.tools.revision, list },
    async dispatch({ toolId: id, input, signal }, caller) {
      const result = 'emit' in caller ? await chatMcp(host, caller, { id, input, signal })
        : await host.dispatcher.call({ id, input }, 'agent', { signal });
      if (!result.ok) throw new CommandRefusal({ code: result.code, message: result.message,
        userAction: result.errorId && 'Share error reference ' + result.errorId + ' if the issue persists.' });
      return result.value;
    },
  });
}

type Surface = ReturnType<typeof bindCommands>;
export function commandHttp(surface: Surface) {
  const callers = new WeakMap<Request, CommandCaller>();
  const handle = createMcpHttpHandler<CommandCaller>({ ...surface, call: (call, { context }) => discovery(surface, call, context) }, {
    serverName: 'sanaa-studio', serverVersion: appVersion, maxRequestBodyBytes: studioLimits.jsonRequestBytes,
    resolveContext: request => callers.get(request) ?? new Response(null, { status: 401 }),
  });
  return (request: Request, context: CommandCaller) => { callers.set(request, context); return handle(request); };
}

/** The same call the MCP mount makes, with its chat events, for a run that reaches Studio without MCP. */
export function commandCall(surface: Surface, request: Parameters<Surface['call']>[0], context: McpRun) {
  return discovery(surface, request, context);
}

/** The listing of one tool tools/list offers, or undefined for any other ID. */
export function listedCommand(surface: Surface, id: string) {
  return surface.providerTools.find(tool => tool.id === id);
}

async function discovery(surface: Surface, request: Parameters<Surface['call']>[0], context: CommandCaller) {
  if (!('emit' in context) || ![META_TOOLS.search, META_TOOLS.describe].some(name => name === request.name)) return surface.call(request, { context });
  const id = randomUUID();
  context.emit({ kind: 'tool_use', name: request.name, id, input: boundedPreview(request.input) });
  const result = await surface.call(request, { context });
  context.emit({ kind: 'tool_result', toolUseId: id, content: await toolResultPreview(result.content), isError: result.isError === true });
  return result;
}

export function commandSurfaceTesting() { return import('@jini-ai/mcp/testing'); }
