import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { describe } from './files.mjs';

const inventory = {
  available: 'library.list', trash: 'library.trash.list', folders: 'folder.list',
  projects: 'project.list', documents: 'canvas.document.list', videoJobs: 'video.jobs.list',
};
const limit = 100;

function readPage(page) {
  if (!Array.isArray(page)) return page;
  return { items: page, next: page.length === limit ? page.at(-1).id : undefined };
}

async function list(studio, tool) {
  const rows = [];
  let after;
  for (;;) {
    const { items, next } = readPage(await studio.call(tool, { limit, after }));
    rows.push(...items);
    if (!next) return rows;
    if (next === after) throw new Error(tool + ' returned a repeated cursor.');
    after = next;
  }
}

export async function snapshot(studio) {
  const entries = await Promise.all(Object.entries(inventory).map(async ([key, tool]) => [key, await list(studio, tool)]));
  const conversations = await studio.call('chat.conversation.list');
  return Object.fromEntries([...entries, ['conversations', conversations]]);
}

export function added(before, after) {
  const existing = new Set(before.map(row => row.id));
  return after.filter(row => !existing.has(row.id));
}

function diff(before, after) {
  const current = new Map(after.map(row => [row.id, row]));
  return {
    added: added(before, after).map(row => row.id),
    missing: before.filter(row => !current.has(row.id)).map(row => row.id),
    changed: before.filter(row => current.has(row.id) && !isDeepStrictEqual(row, current.get(row.id))).map(row => row.id),
  };
}

async function removeConversation(studio, id) {
  for (let attempt = 0; ; attempt++) {
    try { return await studio.call('chat.conversation.delete', { id }); }
    catch (error) {
      if (error.code !== 'busy' || attempt >= 30) throw error;
      await delay(250);
    }
  }
}

async function cleanupRows(studio, { baseline, current, cleanup }) {
  for (const row of added(baseline.available, current.available)) {
    await attempt(cleanup, { tool: 'asset.trash', id: row.id }, () => studio.call('asset.trash', { id: row.id }));
  }
  for (const row of added(baseline.trash, current.trash)) {
    if (baseline.available.some(asset => asset.id === row.id)) {
      await attempt(cleanup, { tool: 'asset.restore', id: row.id }, () => studio.call('asset.restore', { id: row.id }));
    }
  }
  for (const row of added(baseline.conversations, current.conversations)) {
    await attempt(cleanup, { tool: 'chat.conversation.delete', id: row.id }, () => removeConversation(studio, row.id));
  }
}

async function attempt(cleanup, target, action) {
  try {
    await action();
    cleanup.actions.push({ ...target, ok: true });
  } catch (error) {
    cleanup.actions.push({ ...target, ok: false, error: describe(error) });
  }
}

export async function restore(studio, { baseline, fixtureUploads }) {
  const cleanup = { ok: false, actions: [] };
  if (!baseline) return { ...cleanup, error: 'The baseline could not be read.' };
  try {
    const current = await snapshot(studio);
    cleanup.unconfirmedUploadReleases = fixtureUploads
      .filter(({ uploadId }) => ![...current.available, ...current.trash].some(row => row.importReceipt?.uploadId === uploadId))
      .map(({ name }) => name);
    await cleanupRows(studio, { baseline, current, cleanup });
    const final = await snapshot(studio);
    cleanup.differences = Object.fromEntries(Object.keys(baseline).map(key => [key, diff(baseline[key], final[key])]));
    cleanup.ok = cleanup.actions.every(action => action.ok) && !cleanup.unconfirmedUploadReleases.length
      && Object.values(cleanup.differences).every(change => Object.values(change).every(ids => !ids.length));
  } catch (error) {
    cleanup.error = describe(error);
  }
  return cleanup;
}
