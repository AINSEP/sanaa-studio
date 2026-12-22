import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useResourceReadings, type ResourceReadingsPorts } from '@jini-ai/ui/resource-monitor';
import { memorySnapshot, type MemorySnapshot } from '@sanaa/contracts';
import type { StudioApi } from './api.js';

type PollResult = { pollIntervalMs: number; memory?: MemorySnapshot };

function resourcePolling(api: StudioApi, browser: Window): {
  ports: ResourceReadingsPorts<PollResult>;
  retry(): void;
  watch(): () => void;
} {
  let paused = false;
  let failures = 0;
  let watchers = 0;
  let pending = false;
  const unavailable = { pollIntervalMs: 60_000 };
  const fetchSnapshot = async (input: { panelOpen: boolean }) => {
    const result = await api.invoke('diagnostics.memory.get', input);
    return result.ok ? memorySnapshot.parse(result.value) : undefined;
  };
  return {
    ports: {
      document: browser.document,
      setTimer: ({ run, delay }) => paused ? 0 : browser.setTimeout(run, delay),
      clearTimer: ({ id }) => { if (id) browser.clearTimeout(id); },
      getBridge: () => ({
        async getResources(input) {
          if (paused || pending) return unavailable;
          pending = true;
          const memory = await fetchSnapshot(input).catch(() => undefined);
          pending = false;
          if (memory) {
            failures = 0;
            return { memory, pollIntervalMs: memory.pollIntervalMs };
          }
          // Retry once after a failed refresh; pause after a repeated failure unless a page is showing the
          // readings. Opening the dialog or that page can retry.
          failures += 1;
          paused = failures > 1 && !watchers;
          return unavailable;
        },
      }),
    },
    retry,
    watch: () => {
      watchers += 1;
      retry();
      return () => { watchers -= 1; };
    },
  };
  function retry() { paused = false; failures = 0; }
}

const ResourcesContext = createContext<{
  open: boolean;
  setOpen(open: boolean): void;
  memory?: MemorySnapshot;
  /** Keeps readings coming while the caller shows them; returns the release. */
  watch(): () => void;
} | null>(null);

export function ResourcesProvider({ api, children }: { api: StudioApi; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const polling = useMemo(() => resourcePolling(api, window), [api]);
  const [attempt, restart] = useState(0);
  const snapshot = useResourceReadings({ panelOpen: open, ports: polling.ports }, { refreshKey: String(attempt) });
  const watch = useCallback(() => {
    const release = polling.watch();
    // A paused poll has no timer left, so the readings effect has to start again.
    restart(value => value + 1);
    return release;
  }, [polling]);
  const changeOpen = (next: boolean) => {
    if (next) polling.retry();
    setOpen(next);
  };
  return <ResourcesContext.Provider value={{ open, setOpen: changeOpen, memory: snapshot?.memory, watch }}>{children}</ResourcesContext.Provider>;
}

export function useResources() {
  const context = useContext(ResourcesContext);
  if (!context) throw new Error('ResourcesProvider is missing.');
  return context;
}
