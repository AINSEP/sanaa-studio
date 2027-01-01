import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Asset, MediaKind, ModuleViewHost } from '@sanaa/contracts';
import { readAssetPage, type AssetProblem as Problem } from '../shared/library-reads.js';

type AssetRead =
  | { state: 'loading' }
  | { state: 'ready'; items: Asset[]; next?: string }
  | ({ state: 'failed' } & Problem)
  | ({ state: 'incomplete'; items: Asset[]; next: string } & Problem);
type Query = { read: ModuleViewHost['read']; kind?: MediaKind; revision?: string };
type Data = Extract<AssetRead, { items: Asset[] }>;

async function load({ read, kind }: Query, previous?: Data): Promise<AssetRead> {
  const page = await readAssetPage(read, kind, previous?.next);
  if ('problem' in page) return previous?.next
    ? { ...page.problem, state: 'incomplete', items: previous.items, next: previous.next }
    : { ...page.problem, state: 'failed' };
  return { state: 'ready', items: [...previous?.items ?? [], ...page.items], next: page.next };
}

export function usePicker(read: Query['read'], kind?: MediaKind, revision?: string) {
  const query = useMemo(() => ({ read, kind, revision }), [read, kind, revision]);
  const [pageState, setPage] = useState<{ query: Query; result: AssetRead }>();
  const [pending, setPending] = useState(false);
  const sequence = useRef(0);
  const result: AssetRead = pageState?.query === query ? pageState.result : { state: 'loading' };
  const data = 'items' in result ? result : undefined;
  const request = useCallback(async (previous?: Data) => {
    const id = ++sequence.current;
    const value = await load(query, previous);
    if (sequence.current !== id) return;
    setPage({ query, result: value });
    setPending(false);
  }, [query]);
  useEffect(() => {
    const latest = sequence;
    void request();
    return () => { latest.current++; };
  }, [request]);
  const retry = () => { setPending(true); return request(data); };
  return { result, items: data?.items ?? [], loading: pending || result.state === 'loading', more: data?.next ? retry : undefined, retry };
}
