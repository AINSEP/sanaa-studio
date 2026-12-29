import { useMemo, useState } from 'react';
import { document, type CanvasDocument } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../shared/api.js';
import { type Session, useReadState } from '../shared/hooks.js';
import { newestCopy } from '../shared/newest-copy.js';
import { useSavedList } from '../shared/saved-list-read.js';

const summary = document.pick({ id: true, name: true, slug: true }).strip();
const summaries = z.array(summary);
const openDocument = document.nullable();

function documentReads(api: StudioApi): StudioApi {
  return { ...api, async invoke(id, input, approval) {
    const result = await api.invoke(id, input, approval);
    if (id === 'canvas.state.get' && !result.ok && result.code === 'not_found') return { ok: true, value: null };
    return result;
  } };
}

type Choice = { slug?: string; id: string };
type OpenOptions = { slug?: string; openCanvas?(slug: string): void; latest?: CanvasDocument };

export function useCanvasDocuments({ api, stamp }: Session, { slug, openCanvas, latest }: OpenOptions, pollStamp: number) {
  const reader = useMemo(() => documentReads(api), [api]);
  const [chosen, choose] = useState<Choice>();
  const [deleted, setDeleted] = useState(() => new Set<string>());
  // The list is large, so the timer reads it only while no drawing is open: an agent may be making the first one.
  const kept = chosenId(chosen, slug);
  const isOpen = !!kept && !deleted.has(kept);
  const listedRead = useSavedList({ api, stamp, pollStamp: isOpen ? undefined : pollStamp, id: 'canvas.document.list', args: JSON.stringify({ slug }), schema: summaries });
  const listed = (listedRead.value ?? []).filter(item => !deleted.has(item.id));
  const id = (isOpen || slug !== undefined ? kept : undefined) ?? addressed(listed, slug);
  const nextChoice = reconcileChoice({ slug, id }, kept);
  if (nextChoice) choose(nextChoice);
  const state = useReadState({ api: reader, stamp, pollStamp, id: 'canvas.state.get', args: JSON.stringify({ documentId: id }),
    schema: openDocument, enabled: !!id });
  const nextDeleted = knownDeletions(deleted, id, state.value);
  if (nextDeleted !== deleted) setDeleted(nextDeleted);
  const doc = displayedDocument(id, state.value, latest);
  const documents = menuDocuments(listed, doc, state.value === null ? id : undefined);

  function open(item: z.infer<typeof summary>) {
    choose({ id: item.id, slug: openCanvas ? item.slug : slug });
    openCanvas?.(item.slug);
  }
  return { documents, doc, failures: [listedRead, state], open, refreshDocuments: listedRead.retry,
    selectDocument: (id: string) => { const item = documents.find(item => item.id === id); if (item) open(item); } };
}

function reconcileChoice(choice: { slug?: string; id?: string }, kept?: string): Choice | undefined {
  // Keep the automatic choice stable even if a later list read changes its order.
  const { slug, id } = choice;
  if (id && id !== kept) return { slug, id };
}

function knownDeletions(previous: Set<string>, id: string | undefined, value: CanvasDocument | null | undefined) {
  // The list may still contain a drawing after its state reports that it is gone.
  if (!id || value === undefined) return previous;
  const deleted = value === null;
  if (previous.has(id) === deleted) return previous;
  const next = new Set(previous);
  if (deleted) next.add(id);
  else next.delete(id);
  return next;
}

function chosenId(chosen: Choice | undefined, slug?: string) {
  return chosen?.slug === slug ? chosen?.id : undefined;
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
  return newestCopy(id, read, latest);
}
