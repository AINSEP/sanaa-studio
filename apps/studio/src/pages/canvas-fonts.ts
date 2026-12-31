import { useInstalledFonts } from '../shared/font-reads.js';
import { useEffect, useMemo, useState } from 'react';
import { brand, textLayout, textOutline, type Artboard, type TextOutline } from '@sanaa/contracts';
import { type Session, useReadState } from '../shared/hooks.js';

type Request = { layerId: string; fontId: string; text: string; width: number };
type Outlines = Record<string, TextOutline | null>;
type Drawn = { requests: string; outlines: Outlines };
const none: Outlines = {};
// One object for the life of the module, not one per render.
const activeBrand = brand.nullable();

export function useCanvasTypography(session: Session, board?: Artboard) {
  const { api, stamp } = session;
  const fontsRead = useInstalledFonts({ api, stamp }), fonts = fontsRead.value;
  const activeRead = useReadState({ api, stamp, id: 'brand.get', args: '{}', schema: activeBrand }), active = activeRead.value;
  const requests = JSON.stringify(board ? outlineRequests(board) : []);
  const fontIds = (fonts?.items ?? []).map(f => f.id).sort().join(',');
  // Installing a font changes the available outlines even when the text is unchanged.
  const batch = useMemo(() => ({ requests, fontIds }), [requests, fontIds]);
  const [drawn, setDrawn] = useState<Drawn>();
  useEffect(() => {
    const { requests } = batch;
    if (requests === '[]') return;
    let active = true;
    void load({ api, requests: JSON.parse(requests) as Request[], active: () => active }).then(outlines => {
      if (active) setDrawn({ requests, outlines });
    });
    return () => { active = false; };
  }, [api, batch]);
  const outlines = useMemo(() => stillDrawn(drawn, requests), [drawn, requests]);
  return { failures: [fontsRead, activeRead], fonts: fonts?.items ?? [], brand: active, outlines };
}

/** One outline for each layer in a chosen typeface. Its box decides where the lines break, so resizing asks again. */
function outlineRequests(board: Artboard): Request[] {
  return board.layers.flatMap(({ id, bounds, content }) => {
    if (content.kind !== 'text' || !content.fontId) return [];
    const box = { width: bounds.width * board.width, height: bounds.height * board.height };
    return [{ layerId: id, fontId: content.fontId, text: content.text, width: textLayout(box, content.fontSize).width }];
  });
}

/** A resized layer keeps its outline until the one for its new width arrives, rather than flash the default typeface. */
function stillDrawn(drawn: Drawn | undefined, requests: string): Outlines {
  if (!drawn) return none;
  if (drawn.requests === requests) return drawn.outlines;
  const same = ({ layerId, fontId, text }: Request) => JSON.stringify([layerId, fontId, text]);
  const before = new Set((JSON.parse(drawn.requests) as Request[]).map(same));
  return Object.fromEntries((JSON.parse(requests) as Request[]).filter(request => before.has(same(request)))
    .map(({ layerId }) => [layerId, drawn.outlines[layerId] ?? null]));
}

async function load(input: { api: Session['api']; requests: Request[]; active(): boolean }) {
  const outlines: Outlines = {};
  const byText = new Map<string, TextOutline | null>();
  let total = 0;
  // Deduplicate repeated labels and avoid stampeding the local renderer on a large artboard.
  for (const { layerId, fontId, text, width } of input.requests) {
    if (!input.active() || total > 120_000_000) break;
    const key = JSON.stringify([fontId, text, width]);
    if (!byText.has(key)) byText.set(key, await outline(input.api, { id: fontId, text, width }));
    const value = byText.get(key) ?? null;
    outlines[layerId] = value;
    total += (typeof value === 'string' ? value : value?.path)?.length ?? 0;
  }
  return outlines;
}

async function outline(api: Session['api'], query: { id: string; text: string; width: number }) {
  const result = await api.invoke('fonts.outline', query).catch(() => undefined);
  return result?.ok ? textOutline.nullable().safeParse(result.value).data ?? null : null;
}
