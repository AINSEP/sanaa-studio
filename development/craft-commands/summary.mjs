import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sample } from './catalog.mjs';
import { indexFinal, readLog, totals } from './log.mjs';

const firstLine = '| Engine | Catalog | Rows | Generated inputs | Passed + confirmed | Passed, unchecked | Passed, changed only | Wrong | Engine failed '
  + '| Studio failed | Input failed | Unknown | Generated input refused | Unavailable | Skipped |';
const rule = '|---|' + '---:|'.repeat(14);
// GitHub drops a step summary over 1 MiB, so a longer list is cut here; the uploaded logs keep every row.
const listedFailures = 3000;
const reasonChars = 160;

export async function joinLogs(entries, settings) {
  let ok = true;
  let rows = 0;
  const report = [firstLine, rule];
  const diagnostics = [];
  const failures = [];
  const refusals = [];
  for (const entry of entries) {
    try {
      const content = await load(entry, settings.dir, settings);
      const { seen, missing } = indexFinal(content, entry.ids);
      const coverage = content.find(row => row.kind === 'coverage') ?? {};
      if (missing.length) diagnostics.push(entry.engine + ': ' + missing.length + ' missing final rows.');
      diagnostics.push(...disagreementLines(entry.engine, coverage.unavailableDisagreements));
      if (coverage.readOnlyChanged?.length) {
        diagnostics.push(entry.engine + ': read-only in its catalog but changed the document: ' + coverage.readOnlyChanged.join(', '));
      }
      ok = ok && !missing.length && complete(coverage) && catalogMatches(content);
      rows += seen.size;
      report.push(tableRow(entry, seen));
      failures.push(...engineFailures(entry.engine, seen));
      refusals.push(...refusalLines(entry.engine, seen.values()));
    } catch (error) {
      ok = false;
      diagnostics.push(entry.engine + ': ' + error.message);
      report.push(tableRow(entry, new Map()));
    }
  }
  const expected = entries.reduce((sum, entry) => sum + entry.ids.length, 0);
  report.push('', 'Final rows: ' + rows + ' / ' + expected, '', ...diagnostics);
  report.push('', ...failureList(failures), '', 'Generated inputs refused (not failures; see the logs):', '', ...refusals);
  const markdown = report.join('\n') + '\n';
  process.stdout.write(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);
  return ok && rows === expected && (Boolean(settings.engine) || expected === 7980);
}

function complete({ controls, studio, unknownFailures, unavailableDisagreements }) {
  return Boolean(controls && studio) && !unknownFailures?.length && !unavailableDisagreements?.length;
}

function disagreementLines(engine, rows = []) {
  return rows.map(({ command, listed, ran }) => '- ' + engine + ' `' + command + '` '
    + (listed ? 'is listed as unavailable but was ' + ran + '.' : 'cannot run but is not listed as unavailable.'));
}

function tableRow({ engine, ids }, seen) {
  return '| ' + [engine, ids.length, ...Object.values(totals(seen.values()))].join(' | ') + ' |';
}

function engineFailures(engine, seen) {
  return [...seen.values()].filter(row => row.ran === 'failed' && row.fault === 'engine').map(row => {
    const reason = String(row.reason ?? 'No reason.').replace(/\s+/gu, ' ').slice(0, reasonChars);
    return '- ' + engine + ' `' + row.command + '` (' + row.inputSource + ' input): `' + reason.replaceAll('`', "'") + '`';
  });
}

// Keep raw messages in the audit log, where they can be read alongside the input and reply.
const refusalReasons = [
  ['Selection', /\b(?:nothing (?:is )?selected|no selection|select (?:a|an|at least|one|two|three|the))\b/iu],
  ['File or media', /\b(?:file|folder|path|media|footage|format|codec|encoder)\b/iu],
  ['Invalid input', /\b(?:argument|parameter|param|invalid|expected|must be|required|missing (?:id|value|field))\b/iu],
  ['Document or session state', /\b(?:empty|nothing to|no such|does not exist|no \w+ (?:open|selected)|not (?:in|on) (?:a|the))\b/iu],
];

export function refusalLines(engine, rows) {
  const groups = new Map();
  let count = 0;
  for (const { ran, command, reason } of rows) {
    if (ran !== 'refused') continue;
    const group = refusalReasons.find(([, pattern]) => pattern.test(reason))?.[0] ?? 'Other engine response';
    const commands = groups.get(group) ?? [];
    commands.push(command);
    groups.set(group, commands);
    count++;
  }
  return ['- ' + engine + ': ' + count, ...[...groups].toSorted().map(([group, commands]) =>
    '  - ' + group + ' (' + commands.length + '): ' + commands.toSorted().map(id => '`' + id + '`').join(', '))];
}

function failureList(failures) {
  const rest = failures.length - listedFailures;
  return ['Engine failures: ' + failures.length, '', ...failures.slice(0, listedFailures),
    ...(rest > 0 ? ['- ' + rest + ' more in the uploaded logs.'] : [])];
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
  return first && second && first.ran === second.ran && first.checked === second.checked && first.fault === second.fault
    && first.inputSource === second.inputSource;
}
