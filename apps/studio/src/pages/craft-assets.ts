import { useEffect, useMemo, useRef, useState } from 'react';
import { asset, type Asset, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { z } from 'zod';

const page = z.object({ items: z.array(asset), next: z.string().nullish() });
type Problem = { code: string; message: string; errorId?: string };
type AssetRead =
  | { state: 'loading' }
  | { state: 'ready'; items: Asset[]; next?: string }
  | ({ state: 'failed' } & Problem)
  | ({ state: 'incomplete'; items: Asset[]; next: string } & Problem);
type Query = { read: ModuleViewHost['read']; kind?: MediaKind; revision?: string };
type Data = Extract<AssetRead, { items: Asset[] }>;

async function load({ read, kind }: Query, previous?: Data): Promise<AssetRead> {
  const input = { kind, limit: 100, after: previous?.next };
  const failed = (error: Problem): AssetRead => previous?.next
    ? { ...error, state: 'incomplete', items: previous.items, next: previous.next }
    : { ...error, state: 'failed' };
  try {
    const result = read.outcome ? await read.outcome('library.list', input)
      : { ok: true as const, value: await read('library.list', input) };
    if (result && !result.ok) return failed(result);
    const data = page.safeParse(result?.value).data;
    if (!data) return failed({ code: 'invalid_input', message: 'Invalid Library page' });
    return { state: 'ready', items: [...previous?.items ?? [], ...data.items], next: data.next ?? undefined };
  } catch {
    return failed({ code: 'disconnected', message: 'Library read interrupted' });
  }
}

export function usePicker(read: Query['read'], kind?: MediaKind, revision?: string) {
  const query = useMemo(() => ({ read, kind, revision }), [read, kind, revision]);
  const [pageState, setPage] = useState<{ query: Query; result: AssetRead }>();
  const [pending, setPending] = useState(false);
  const sequence = useRef(0);
  const result: AssetRead = pageState?.query === query ? pageState.result : { state: 'loading' };
  const data = 'items' in result ? result : undefined;
  async function request(previous?: Data) {
    const id = ++sequence.current;
    setPending(true);
    const value = await load(query, previous);
    if (sequence.current !== id) return;
    setPage({ query, result: value });
    setPending(false);
  }
  useEffect(() => {
    void request();
    return () => { sequence.current++; };
  }, [query]);
  const retry = () => request(data);
  return { result, items: data?.items ?? [], loading: pending || result.state === 'loading', more: data?.next ? retry : undefined, retry };
}
