import { useRef, useState } from 'react';
import { document, type CanvasDocument } from '@sanaa/contracts';

export function useCanvasSave(refresh: () => void) {
  const [latest, setLatest] = useState<CanvasDocument>();
  const [pending, count] = useState(0);
  const [failed, markFailed] = useState(false);
  const confirmed = useRef<CanvasDocument | undefined>(undefined);
  function accept(raw: unknown) {
    const parsed = document.safeParse(raw);
    if (!parsed.success) return;
    const next = parsed.data;
    if (confirmed.current?.id === next.id && confirmed.current.revision > next.revision) return;
    confirmed.current = next;
    setLatest(next);
  }
  async function save(request: Promise<unknown>) {
    count(value => value + 1);
    try {
      const result = await request;
      accept(result);
      markFailed(result === undefined);
      if (result === undefined) refresh();
      return result;
    } finally { count(value => value - 1); }
  }
  return { latest, confirmed, save, status: pending ? 'saving' as const : failed ? 'failed' as const : 'saved' as const };
}
