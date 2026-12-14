import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useResourceReadings, type ResourceReadingsPorts } from '@jini-ai/ui/resource-monitor';
import { memorySnapshot, type MemorySnapshot } from '@sanaa/contracts';
import type { StudioApi } from './api.js';

type PollResult = { pollIntervalMs: number; memory?: MemorySnapshot };

function resourcePolling(api: StudioApi, browser: Window): {
  ports: ResourceReadingsPorts<PollResult>;
  retry(): void;
} {
  let paused = false;
  let failures = 0;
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
          // Retry once after a failed refresh; pause after a repeated failure. Opening the dialog can retry.
          failures += 1;
          paused = failures > 1;
          return unavailable;
        },
      }),
    },
    retry: () => { paused = false; failures = 0; },
  };
}

const ResourcesContext = createContext<{
  open: boolean;
  setOpen(open: boolean): void;
  memory?: MemorySnapshot;
} | null>(null);

export function ResourcesProvider({ api, children }: { api: StudioApi; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const polling = useMemo(() => resourcePolling(api, window), [api]);
  const snapshot = useResourceReadings({ panelOpen: open, ports: polling.ports });
  const changeOpen = (next: boolean) => {
    if (next) polling.retry();
    setOpen(next);
  };
  return <ResourcesContext.Provider value={{ open, setOpen: changeOpen, memory: snapshot?.memory }}>{children}</ResourcesContext.Provider>;
}

export function useResources() {
  const context = useContext(ResourcesContext);
  if (!context) throw new Error('ResourcesProvider is missing.');
  return context;
}
