import { useEffect, useState } from 'react';
import { brand, fontList, fontOutline, type Artboard } from '@sanaa/contracts';
import { type Session, useReadState } from '../shared/hooks.js';

type Request = { layerId: string; fontId: string; text: string };
type Outlines = Record<string, string | null>;
const none: Outlines = {};
// One object for the life of the module: `useRead` reads again whenever its schema changes.
const activeBrand = brand.nullable();

export function useCanvasTypography(session: Session, board?: Artboard) {
  const { api, stamp } = session;
  const fontsRead = useReadState({ api, stamp, id: 'fonts.list', args: '{"limit":100}', schema: fontList }), fonts = fontsRead.value;
  const activeRead = useReadState({ api, stamp, id: 'brand.get', args: '{}', schema: activeBrand }), active = activeRead.value;
  const requests = JSON.stringify(board?.layers.flatMap(({ id, content }) =>
    content.kind === 'text' && content.fontId ? [{ layerId: id, fontId: content.fontId, text: content.text }] : []) ?? []);
  const [drawn, setDrawn] = useState<{ requests: string; outlines: Outlines }>();
  useEffect(() => {
    if (requests === '[]') return;
    let active = true;
    void load({ api, requests: JSON.parse(requests) as Request[], active: () => active }).then(outlines => {
      if (active) setDrawn({ requests, outlines });
    });
    return () => { active = false; };
  }, [api, requests, (fonts?.items ?? []).map(f => f.id).sort().join(',')]);
  return { failures: [fontsRead, activeRead], fonts: fonts?.items ?? [], brand: active, outlines: drawn?.requests === requests ? drawn.outlines : none };
}

async function load(input: { api: Session['api']; requests: Request[]; active(): boolean }) {
  const outlines: Outlines = {};
  const byText = new Map<string, string | null>();
  let total = 0;
  // Deduplicate repeated labels and avoid stampeding the local renderer on a large artboard.
  for (const { layerId, fontId, text } of input.requests) {
    if (!input.active() || total > 12 * 1024 * 1024) break;
    const key = JSON.stringify([fontId, text]);
    if (!byText.has(key)) byText.set(key, await outline(input.api, { id: fontId, text }));
    const value = byText.get(key) ?? null;
    outlines[layerId] = value;
    total += value?.length ?? 0;
  }
  return outlines;
}

async function outline(api: Session['api'], query: { id: string; text: string }) {
  const result = await api.invoke('fonts.outline', query).catch(() => undefined);
  return result?.ok ? fontOutline.nullable().safeParse(result.value).data ?? null : null;
}
