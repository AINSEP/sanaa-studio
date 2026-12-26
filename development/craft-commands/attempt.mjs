import { evidence } from './log.mjs';

export function parse(text) {
  try { return JSON.parse(text); }
  catch { return text; }
}

// A check which fails lists what it found instead of giving an error.
function said(body) {
  const issues = Array.isArray(body.issues) ? body.issues.map(issue => issue?.message ?? JSON.stringify(issue)) : [];
  return String(body.error?.message ?? body.error ?? body.message ?? (issues.join(' ') || 'Engine reported failure.'));
}

export function failure(text) {
  const body = parse(text);
  if (typeof body === 'string') {
    return /^\s*(?:error\s*:|(?:invalid|missing|required|unknown|unsupported|no)\s+(?:command|parameter|argument|input|selection|document|layer|clip)|command\s+(?:failed|unavailable))/i.test(body)
      ? body : undefined;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  if (body.ok === false || body.success === false || body.error || body.isError === true || body.status === 'error') {
    return said(body);
  }
  if (Array.isArray(body.errors) && body.errors.length > 0) return JSON.stringify(body.errors);
}

// JSON-RPC's internal error and a reported panic are the engine failing, not declining the input.
const internalError = -32603;
const panic = /\bpanick?ed\b|\bpanic:/iu;

/** A failure which is not the engine declining the request: no reply, an unreadable one, or an internal error. */
export const lost = result => result.reason !== undefined && (!result.refused || result.internal);

// The engine says the command cannot run in this mode at all: no input or document would change that.
const never = /has no headless tool|not available while file access is confined|disabled for automation|is a desktop UI command|only the person at the keyboard can run it|no recovery folder is set|no displayed snapshot was supplied|kept by the desktop app|commands don't reach the network|doesn't register link openers|speech-to-text is not available in this build|uses ambient filesystem paths and is disabled/u;
export const neverRuns = result => !lost(result) && never.test(result.reason ?? '');

// Whether a failed call was the engine declining it, and whether the engine said it broke while doing so.
function replyKind(raw, result) {
  const envelope = raw === undefined ? undefined : parse(raw);
  return {
    refused: Boolean(envelope?.error || envelope?.result?.isError || result.reported),
    internal: envelope?.error?.code === internalError || panic.test(result.reason ?? ''),
  };
}

export function transcript() {
  const attempts = [];
  let raw;
  let requestId;
  return {
    attempts,
    observeRequest: id => { requestId = id; },
    observeReply: reply => { raw = reply; },
    async invoke(session, input, phase) {
      const start = performance.now();
      raw = undefined;
      requestId = undefined;
      const result = await answer(session, input);
      const { refused, internal } = replyKind(raw, result);
      const entry = { phase, input, requestId: requestId ?? null, ...evidence(raw), milliseconds: performance.now() - start, reason: result.reason ?? null, refused };
      attempts.push(entry);
      return { ...result, requestId, refused, internal };
    },
    /** Any reply to a ping, even "method not found", shows that the session is still there. */
    async alive(session) {
      raw = undefined;
      try {
        await session.ping();
        return true;
      } catch {
        return raw !== undefined;
      }
    },
  };
}

async function answer(session, input) {
  try {
    const text = await session.invoke(input);
    const reason = failure(text);
    return { text, reason, reported: reason !== undefined };
  } catch (error) {
    return { reason: error.message };
  }
}

export async function mustRun(context, command, params = {}) {
  const result = await context.trace.invoke(context.session, context.session.command(command, params), 'setup');
  if (result.reason !== undefined) throw new Error(command + ': ' + result.reason);
  return parse(result.text);
}

/** What a command which only reads the document replies, for comparing the document before and after. */
export async function reading(context, command, params = {}) {
  const result = await context.trace.invoke(context.session, context.session.command(command, params), 'inspection');
  if (result.reason !== undefined) throw new Error(command + ': ' + result.reason);
  return result.text;
}

export async function mustCall(context, name, args = {}) {
  const result = await context.trace.invoke(context.session, tool(name, args), 'setup');
  if (result.reason !== undefined) throw new Error(name + ': ' + result.reason);
  return parse(result.text);
}

export function tool(name, args) {
  return { name, arguments: args };
}
