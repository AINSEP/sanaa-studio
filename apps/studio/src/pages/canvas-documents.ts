import { useEffect, useMemo, useState } from 'react';
import { document, type CanvasDocument } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../shared/api.js';
import { ReadFailure, type Session, useReadState } from '../shared/hooks.js';

const summary = document.pick({ id: true, name: true, slug: true }).strip();
const summaries = z.array(summary);
const openDocument = document.nullable();
const pageSize = 50;

async function listDocuments(api: StudioApi) {
  const documents: z.infer<typeof summaries> = [];
  let after: string | undefined;
  for (;;) {
    const result = await api.invoke('canvas.document.list', { limit: pageSize, after });
    if (!result.ok) return result;
    const page = summaries.safeParse(result.value);
    if (!page.success) throw new ReadFailure('Studio could not read the answer.');
    documents.push(...page.data);
    if (page.data.length < pageSize) return { ok: true as const, value: documents };
    const next = page.data.at(-1)!.id;
    if (after === next) throw new ReadFailure('Studio could not read the answer.');
    after = next;
  }
}

function documentReads(api: StudioApi): StudioApi {
  return { ...api, async invoke(id, input, approval) {
    if (id === 'canvas.document.list') return listDocuments(api);
    const result = await api.invoke(id, input, approval);
    if (id === 'canvas.state.get' && !result.ok && result.code === 'not_found') return { ok: true, value: null };
    return result;
  } };
}

type OpenOptions = { slug?: string; openCanvas?(slug: string): void; latest?: CanvasDocument };

export function useCanvasDocuments({ api, stamp }: Session, { slug, openCanvas, latest }: OpenOptions, pollStamp: number) {
  const reader = useMemo(() => documentReads(api), [api]);
  const listedRead = useReadState({ api: reader, stamp, id: 'canvas.document.list', args: JSON.stringify({ slug }), schema: summaries });
  const listed = listedRead.value ?? [];
  const [chosen, choose] = useState<{ slug?: string; id: string }>();
  const fromAddress = slug === undefined ? listed[0] : listed.find(item => item.slug === slug);
  const id = chosen && chosen.slug === slug ? chosen.id : fromAddress?.id;
  useEffect(() => {
    if (id && (chosen?.id !== id || chosen.slug !== slug)) choose({ slug, id });
  }, [chosen, id, slug]);
  const state = useReadState({ api: reader, stamp: pollStamp, id: 'canvas.state.get', args: JSON.stringify({ documentId: id }),
    schema: openDocument, enabled: !!id });
  const doc = displayedDocument(state.value, latest?.id === id ? latest : undefined);
  const documents = menuDocuments(listed, doc, state.value === null ? id : undefined);

  function open(item: z.infer<typeof summary>) {
    choose({ id: item.id, slug: openCanvas ? item.slug : slug });
    openCanvas?.(item.slug);
  }
  return { documents, doc, failures: [listedRead, state], open, refreshDocuments: listedRead.retry,
    selectDocument: (id: string) => { const item = documents.find(item => item.id === id); if (item) open(item); } };
}

function menuDocuments(listed: z.infer<typeof summaries>, doc?: CanvasDocument, deletedId?: string) {
  if (deletedId) return listed.filter(item => item.id !== deletedId);
  if (doc && !listed.some(item => item.id === doc.id)) return [...listed, summary.parse(doc)];
  return listed;
}

function displayedDocument(read: CanvasDocument | null | undefined, latest?: CanvasDocument) {
  if (read === null) return undefined;
  if (latest && (!read || read.revision < latest.revision)) return latest;
  return read;
}
