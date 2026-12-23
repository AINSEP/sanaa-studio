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
  const [chosen, choose] = useState<{ slug?: string; id: string }>();
  const [deleted, setDeleted] = useState(() => new Set<string>());
  // The list is large, so the timer reads it only while no drawing is open: an agent may be making the first one.
  const kept = chosen?.slug === slug ? chosen?.id : undefined;
  const isOpen = !!kept && !deleted.has(kept);
  const listedRead = useReadState({ api: reader, stamp, pollStamp: isOpen ? undefined : pollStamp, id: 'canvas.document.list', args: JSON.stringify({ slug }), schema: summaries });
  const listed = (listedRead.value ?? []).filter(item => !deleted.has(item.id));
  const id = (isOpen || slug !== undefined ? kept : undefined) ?? addressed(listed, slug);
  useEffect(() => { if (id && id !== kept) choose({ slug, id }); }, [kept, id, slug]);
  const state = useReadState({ api: reader, stamp, pollStamp, id: 'canvas.state.get', args: JSON.stringify({ documentId: id }),
    schema: openDocument, enabled: !!id });
  useEffect(() => {
    if (!id || state.value === undefined) return;
    // The list may still contain a drawing after its state reports that it is gone.
    setDeleted(previous => markDeleted(previous, id, state.value === null));
  }, [id, state.value]);
  const doc = displayedDocument(id, state.value, latest);
  const documents = menuDocuments(listed, doc, state.value === null ? id : undefined);

  function open(item: z.infer<typeof summary>) {
    choose({ id: item.id, slug: openCanvas ? item.slug : slug });
    openCanvas?.(item.slug);
  }
  return { documents, doc, failures: [listedRead, state], open, refreshDocuments: listedRead.retry,
    selectDocument: (id: string) => { const item = documents.find(item => item.id === id); if (item) open(item); } };
}

function markDeleted(previous: Set<string>, id: string, deleted: boolean) {
  if (previous.has(id) === deleted) return previous;
  const next = new Set(previous);
  if (deleted) next.add(id);
  else next.delete(id);
  return next;
}

function addressed(listed: z.infer<typeof summaries>, slug?: string) {
  return (slug === undefined ? listed[0] : listed.find(item => item.slug === slug))?.id;
}

function menuDocuments(listed: z.infer<typeof summaries>, doc?: CanvasDocument, deletedId?: string) {
  if (deletedId) return listed.filter(item => item.id !== deletedId);
  if (doc && !listed.some(item => item.id === doc.id)) return [...listed, summary.parse(doc)];
  return listed;
}

function displayedDocument(id: string | undefined, read: CanvasDocument | null | undefined, latest?: CanvasDocument) {
  if (read === null) return undefined;
  if (latest?.id === id && latest && (!read || read.revision < latest.revision)) return latest;
  return read;
}
