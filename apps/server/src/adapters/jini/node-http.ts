import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ErrorReporter } from '@jini-ai/core/errors/reporter';
import { createNodeMcpHttpHandler } from '@jini-ai/mcp';
import { refuse, studioLimits } from '@sanaa/contracts';

const refusals = { too_large: 'The request is too large.', invalid_json: 'Send a valid JSON request body.' };

/** Jini's node:http mount: it bounds the body, answers a bad one in Studio's words and aborts when the client leaves. */
export function serveNodeMcp(required: {
  req: IncomingMessage; res: ServerResponse; reporter: Pick<ErrorReporter, 'record'>; handle(request: Request): Promise<Response>;
}) {
  const listener = createNodeMcpHttpHandler(required.handle, {
    bodyLimit: studioLimits.jsonRequestBytes, reporter: required.reporter,
    rejectRequestBody: ({ reason }) => Response.json(refuse('invalid_input', refusals[reason]), { status: 400 }),
  });
  return listener(required.req, required.res);
}
