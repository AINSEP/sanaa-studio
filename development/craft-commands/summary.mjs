import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sample } from './catalog.mjs';
import { indexFinal, readLog, totals } from './log.mjs';

const firstLine = '| Engine | Catalog | Rows | Passed + confirmed | Passed, unchecked | Wrong | Engine failed | Studio failed | Input failed | Unknown | Skipped |';
const rule = '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|';

export async function joinLogs(entries, settings) {
  let ok = true;
  let rows = 0;
  const report = [firstLine, rule];
  const diagnostics = [];
  for (const entry of entries) {
    try {
      const content = await load(entry, settings.dir, settings);
      const { seen, missing } = indexFinal(content, entry.ids);
      const coverage = content.find(row => row.kind === 'coverage');
      if (missing.length) diagnostics.push(entry.engine + ': ' + missing.length + ' missing final rows.');
      const complete = coverage?.controls && coverage?.studio && !coverage?.unknownFailures?.length;
      ok = ok && !missing.length && Boolean(complete) && catalogMatches(content);
      rows += seen.size;
      report.push(tableRow(entry, seen));
    } catch (error) {
      ok = false;
      diagnostics.push(entry.engine + ': ' + error.message);
      report.push(tableRow(entry, new Map()));
    }
  }
  const expected = entries.reduce((sum, entry) => sum + entry.ids.length, 0);
  report.push('', 'Final rows: ' + rows + ' / ' + expected, '', ...diagnostics);
  const markdown = report.join('\n') + '\n';
  process.stdout.write(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);
  return ok && rows === expected && (Boolean(settings.engine) || expected === 7927);
}

function tableRow({ engine, ids }, seen) {
  return '| ' + [engine, ids.length, ...Object.values(totals(seen.values()))].join(' | ') + ' |';
}

function catalogMatches(rows) {
  const catalog = rows.find(row => row.kind === 'catalog');
  return catalog?.liveCount > 0 && !catalog.missingCommitted.length && !catalog.missingLive.length;
}

async function load({ engine, release }, directory, settings) {
  const rows = await readLog(join(directory, engine + '.jsonl'));
  const [header] = rows;
  const commit = settings.commit ?? process.env.GITHUB_SHA;
  const run = settings.run ?? process.env.CRAFT_AUDIT_RUN;
  if (header.kind !== 'header' || header.engine !== engine || header.version !== release.version ||
    commit && header.commit !== commit || run && (header.run !== run || header.workingTreeDirty)) throw new Error('Log header does not match this run.');
  if (rows.slice(1).some(row => row.engine !== engine || row.version !== release.version)) {
    throw new Error('Log row contains a different engine or version.');
  }
  return rows;
}

export async function replay(entries, settings, runEngine) {
  const picked = sample(entries.flatMap(({ engine, ids }) => ids.map(command => [engine, command])), 5, settings.seed);
  console.log('Replay seed ' + settings.seed + ' selected ' + picked.length + ' catalog commands.');
  let ok = true;
  for (const entry of entries) {
    const selected = picked.filter(([engine]) => engine === entry.engine).map(([, command]) => command);
    if (!selected.length) continue;
    const ran = await runEngine(entry, { ...settings, selected, 'direct-only': true });
    ok = await compareReplay(entry, { ...settings, selected }) && ran && ok;
  }
  return ok;
}

async function compareReplay(entry, settings) {
  try {
    const first = indexFinal(await load(entry, settings.baseline, settings), entry.ids).seen;
    const second = indexFinal(await load(entry, settings.dir, settings), settings.selected).seen;
    const different = settings.selected.filter(id => !same(first.get(id), second.get(id)));
    if (different.length) console.error(entry.engine + ' replay differed or was missing: ' + different.join(', '));
    return different.length === 0;
  } catch (error) { console.error(entry.engine + ': ' + error.message); return false; }
}

function same(first, second) {
  return first && second && first.ran === second.ran && first.checked === second.checked && first.fault === second.fault;
}
