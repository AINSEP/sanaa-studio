const inventory = { available: 'library.list', trash: 'library.trash.list', videoJobs: 'video.jobs.list' };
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
  return Object.fromEntries(entries);
}

export function added(before, after) {
  const existing = new Set(before.map(row => row.id));
  return after.filter(row => !existing.has(row.id));
}
