import { useSyncExternalStore } from 'react';

/** What each editor's frame reports, by module. The shell reads it from outside the frame, and so does the frame. */
export function frameReports<Report>() {
  const reports = new Map<string, Report>();
  const listeners = new Set<() => void>();
  const changed = () => { for (const listener of listeners) listener(); };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const clear = (moduleId: string) => { if (reports.delete(moduleId)) changed(); };
  return {
    clear,
    publish(moduleId: string, report: Report) {
      reports.set(moduleId, report);
      changed();
      return () => { if (reports.get(moduleId) === report) clear(moduleId); };
    },
    useReport(moduleId: string | undefined) {
      const read = () => moduleId === undefined ? undefined : reports.get(moduleId);
      return useSyncExternalStore(subscribe, read, read);
    },
  };
}
