import type { ProfilerOnRenderCallback } from 'react';
import { recordPage, type PageEnvironment } from '@jini-ai/observability/browser';
import { createBrowserObservabilityPort } from '@jini-ai/observability';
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
  const environment: PageEnvironment = {
    addEventListener: (type, handle, options) => target.addEventListener(type, handle as EventListener, options),
    removeEventListener: (type, handle, capture) => target.removeEventListener(type, handle as EventListener, capture),
    document: target.document, performance: target.performance, PerformanceObserver: target.PerformanceObserver,
  };
  let page = '/';
  const browser = recordPage({ page, observability: {
    ...port,
    recordFinished: operation => port.recordFinished?.({ ...operation, attributes: { ...operation.attributes, page } }),
    // Window error text and stacks can contain addresses, file names and user input.
    reportError({ context }) {
      const error = new Error(context.operation === 'window.error' ? 'Window error' : 'Unhandled promise rejection');
      delete error.stack;
      return port.reportError({ error, context: { operation: context.operation, attributes: { page } } });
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
    view(pattern: string) {
      if (pattern !== page) browser.moved({ page: pattern });
      page = pattern;
      browser.startView({ name: pattern }).ready();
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
