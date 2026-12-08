import { ok, refuse, toolDescribe, toolSearch, type Outcome } from '@sanaa/contracts';
import type { compose } from '../composition/index.js';

export async function metaTool(host: Awaited<ReturnType<typeof compose>>, name: string, input: unknown): Promise<Outcome> {
  switch (name) {
    case 'search_tools': {
      const parsed = toolSearch.safeParse(input);
      return parsed.success ? ok(host.catalog.search(parsed.data)) : refuse('invalid_input', 'Provide a non-empty tool search query.');
    }
    case 'describe_tool': {
      const parsed = toolDescribe.safeParse(input);
      if (!parsed.success) return refuse('invalid_input', 'Provide a valid tool ID.');
      const summary = host.catalog.describe(parsed.data.id);
      return summary ? ok(summary) : refuse('not_found', 'Tool not found.');
    }
    case 'invoke': return host.dispatcher.call(input, 'agent');
    default: return refuse('not_found', 'MCP exposes search_tools, describe_tool and invoke.');
  }
}
