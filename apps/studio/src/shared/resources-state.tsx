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
          if (paused) return unavailable;
          const memory = await fetchSnapshot(input).catch(() => undefined);
          // Do not retry a failed API on a timer or a visibility change. Opening the dialog can retry.
          paused = !memory;
          return memory ? { memory, pollIntervalMs: memory.pollIntervalMs } : unavailable;
        },
      }),
    },
    retry: () => { paused = false; },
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
