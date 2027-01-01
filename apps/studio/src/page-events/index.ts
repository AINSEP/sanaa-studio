import type { ProfilerOnRenderCallback } from 'react';
import { recordPage, type PageEnvironment } from '@jini-ai/observability/browser';
import { createBrowserObservabilityPort, redactedError } from '@jini-ai/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { createErrorReporter } from '@jini-ai/core/errors/reporter';
import { pageEventsPath } from '@sanaa/contracts';

/**
 * Sends what the page sees go wrong to the server's local trace through Jini's browser port.
 * The returned reporter is for error boundaries, so a failed view gets an error reference.
 */
export function startPageEvents(target: EventTarget & Omit<PageEnvironment, 'addEventListener' | 'removeEventListener'>, optional: { fetch?: typeof fetch } = {}) {
  const port = createBrowserObservabilityPort({ path: pageEventsPath }, { ...optional, page: target });
  const reporter = createErrorReporter({
    catalog: createErrorCatalog({ sentences: [], scopes: [] }), observability: port,
    logger: { warn: log, error: log }, versions: { app: 'studio-page', jini: 'studio-page' },
    clock: { nowMs: () => Date.now() }, ids: { newId: () => mintToolErrorId({ randomHex }) },
  });
  const scripts = scriptErrors(target);
  const environment: PageEnvironment = {
    addEventListener: (type, handle, options) => target.addEventListener(type, scripts.listener(type, handle as EventListener), options),
    removeEventListener: (type, handle, capture) => target.removeEventListener(type, scripts.listener(type, handle as EventListener), capture),
    document: target.document, performance: target.performance, PerformanceObserver: target.PerformanceObserver,
  };
  let page = '/';
  const browser = recordPage({ page, observability: {
    ...port,
    recordFinished: operation => port.recordFinished?.({ ...operation, attributes: { ...operation.attributes, page } }),
    // Window error text and stacks can contain addresses, file names and user input.
    reportError({ error, context }) {
      const safe = redactedError({ error }, { extraPatterns: pagePrivacy });
      keepCoordinates(safe, scripts.frame);
      return port.reportError({ error: safe, context });
    },
  } }, { environment, signals: port });
  const render: ProfilerOnRenderCallback = (...[name, phase, durationMs, baseDurationMs, startTime]) => {
    port.recordFinished?.({
      kind: 'react.render', name, startedAt: performance.timeOrigin + startTime,
      durationMs, outcome: phase, failed: false, attributes: { baseDurationMs },
    });
  };
  return {
    reporter,
    render,
    flush: port.flush,
    view(pattern: string, navigatedAt?: number) {
      if (pattern !== page) browser.moved({ page: pattern });
      page = pattern;
      return browser.startView({ name: pattern, navigatedAt });
    },
    dispose() { browser.dispose(); port.dispose(); void port.flush(); },
  };
}

function log({ message }: { message: string }, options?: { meta?: Record<string, unknown> }) {
  console.error(message, options?.meta ?? '');
}

function randomHex({ bytes }: { bytes: number }) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Keep fixed browser diagnostics and stack coordinates. Arbitrary exception text,
// source URLs and even function names can come from the open document.
const browserType = '(?:Error|TypeError|RangeError|ReferenceError|SyntaxError|NetworkError|AbortError)';
const diagnostic = '(?:Failed to fetch|Maximum call stack size exceeded|Invalid array length|Script error[.]|Cannot convert undefined or null to object)';
const prefix = '(?:    at |' + browserType + ': )';
const pagePrivacy = [{
  name: 'studio_page',
  regex: new RegExp('(?:(?<=^' + prefix + ')|^(?!' + prefix + '))(?!(?:' + browserType + '|' + diagnostic + ')$).+?(?=:\\d+:\\d+\\)?$|$)', 'gm'),
}];

const hiddenLocation = /^(?:    at )?\[REDACTED:studio_page\]:(\d+):(\d+)\)?$/gm;

/** Jini's port keeps a frame only when it ends in an absolute location, so hidden and script locations use that form. */
function keepCoordinates(error: Error & { errors?: unknown }, script?: string) {
  let stack = (error.stack ?? '').replace(hiddenLocation, '    at /hidden:$1:$2');
  // The port drops a stack's first line and keeps only the first frames, so a title and the script's location lead.
  if (script || stack.startsWith('    at ')) {
    stack = [error.name + ': ' + error.message, ...(script ? ['    at ' + script] : []), stack].join('\n');
  }
  if (stack) error.stack = stack;
  for (const linked of [error.cause, ...(Array.isArray(error.errors) ? error.errors : [])]) {
    if (linked instanceof Error) keepCoordinates(linked);
  }
}

/** Jini reads the exception or message synchronously. Keep the browser's separate location through redaction. */
function scriptErrors(target: EventTarget & { location?: { origin: string } }) {
  const listeners = new WeakMap<EventListener, EventListener>();
  let frame: string | undefined;
  return {
    get frame() { return frame; },
    listener(type: string, handle: EventListener) {
      if (type !== 'error') return handle;
      const wrapped = listeners.get(handle) ?? ((event: Event) => {
        const script = event as ErrorEvent;
        frame = coordinate(script, target.location?.origin);
        try {
          const message = script.message?.replace(/^Uncaught (?:(?:Type|Range|Reference|Syntax)?Error: )?/, '');
          handle(script.error || !message ? event : Object.assign(new Event('error'), { message }));
        } finally { frame = undefined; }
      });
      listeners.set(handle, wrapped);
      return wrapped;
    },
  };
}

function coordinate(event: ErrorEvent, origin?: string) {
  if (!Number.isSafeInteger(event.lineno) || !origin) return;
  const url = URL.parse(event.filename, origin);
  const file = url?.origin === origin && url.pathname.match(/^\/assets\/([a-zA-Z0-9_-]{1,80}-[a-f0-9]{8}\.js)$/)?.[1];
  const column = Number.isSafeInteger(event.colno) ? event.colno : 0;
  return (file ? '/assets/' + file : '/script') + ':' + event.lineno + ':' + column;
}
