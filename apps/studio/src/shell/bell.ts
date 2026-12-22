import { useEffect, useState } from 'react';
import { readDockPreference, saveDockPreference } from '../shared/preferences.js';

type Activity = readonly { caller: 'owner' | 'agent'; occurred: number }[];

/** Requests waiting for approval, plus what the assistant did since Activity was last open. */
export function bellCount({ approvals, activity, seen }: { approvals?: readonly unknown[]; activity?: Activity; seen: number }) {
  return (approvals?.length ?? 0) + (activity?.filter(row => row.caller === 'agent' && row.occurred > seen).length ?? 0);
}
export const badgeText = (count: number) => count > 9 ? '9+' : String(count);

export function useBell({ approvals, activity }: { approvals?: readonly unknown[]; activity?: Activity }, viewing: boolean) {
  const [seen, setSeen] = useState(() => Number(readDockPreference('seen', '0')) || 0);
  useEffect(() => {
    if (!viewing) return;
    const now = Date.now();
    saveDockPreference('seen', String(now));
    setSeen(now);
  }, [viewing, activity]);
  return bellCount({ approvals, activity, seen: viewing ? Number.MAX_SAFE_INTEGER : seen });
}
