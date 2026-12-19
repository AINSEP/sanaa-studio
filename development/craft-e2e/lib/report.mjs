import { join } from 'node:path';
import { out, readOptional } from './files.mjs';

const verdicts = new Set(['pass', 'fail', 'unclear']);
const statuses = ['ok', 'failed', 'not_run'];

export async function caseRow(spec) {
  const directory = join(out, spec.id);
  const [result, review] = await Promise.all([
    readOptional(join(directory, 'result.json')), readOptional(join(directory, 'verdict.json')),
  ]);
  const verdict = validateVerdict(review);
  const turns = result?.turns ?? spec.turns.map(() => ({ status: 'not_run', events: [], errors: [] }));
  return {
    id: spec.id, intent: spec.intent, engines: spec.engines,
    turns: Object.fromEntries(statuses.map(status => [status, turns.filter(turn => turn.status === status).length])),
    toolCalls: turns.flatMap(turn => turn.events).filter(event => event.kind === 'tool_use' && event.name !== 'studio_approval').length,
    verdict: verdict.verdict, reasons: [...verdict.reasons, ...caseReasons(result, turns)],
    cleanupOk: result?.cleanup.ok ?? null, timeMs: result?.timeMs ?? null,
  };
}

function validateVerdict(review) {
  if (!review) return { verdict: 'unclear', reasons: ['Judge verdict is missing.'] };
  if (!verdicts.has(review.verdict) || !Array.isArray(review.reasons) || !review.reasons.length) {
    return { verdict: 'unclear', reasons: ['Judge verdict has an invalid format.'] };
  }
  if (!review.reasons.every(reason => typeof reason === 'string' && reason.trim())) {
    return { verdict: 'unclear', reasons: ['Judge reasons must be nonempty strings.'] };
  }
  return review;
}

function caseReasons(result, turns) {
  if (!result) return ['Runner result is missing.'];
  const incidents = [
    ...result.errors.map(error => error.stage + ' · ' + error.message),
    ...result.modules.filter(module => !module.ready).map(module => module.id + ' · ' + module.error),
    ...result.jobs.filter(job => job.error).map(job => job.tool + ' job ' + job.id + ' · ' + job.error),
    ...turns.flatMap(turn => turn.errors.map(error => 'Turn ' + turn.number + ' · ' + error.message)),
  ];
  const missing = result.outputChecks.filter(check => !check.present).map(check => check.operation || check.kind);
  if (missing.length) incidents.push('Missing expected artifacts · ' + missing.join(', '));
  return [...incidents, ...cleanupReasons(result.cleanup)];
}

function cleanupReasons(cleanup) {
  const reasons = (cleanup.actions ?? []).filter(action => !action.ok)
    .map(action => action.tool + ' · ' + action.error);
  if (cleanup.error) reasons.push('Cleanup · ' + cleanup.error);
  if (cleanup.unconfirmedUploadReleases?.length) {
    reasons.push('Upload releases unconfirmed · ' + cleanup.unconfirmedUploadReleases.join(', '));
  }
  const residual = Object.entries(cleanup.differences ?? {})
    .filter(([, change]) => Object.values(change).some(ids => ids.length))
    .map(([key, change]) => key + ' (+' + change.added.length + '/−' + change.missing.length + '/~' + change.changed.length + ')');
  if (residual.length) reasons.push('State differences · ' + residual.join(', '));
  return reasons;
}

export function suiteReport(cases, restart) {
  return {
    cases, restart,
    summary: {
      cases: cases.length,
      pass: cases.filter(row => row.verdict === 'pass').length,
      fail: cases.filter(row => row.verdict === 'fail').length,
      unclear: cases.filter(row => row.verdict === 'unclear').length,
      cleanupOk: cases.filter(row => row.cleanupOk).length,
      toolCalls: cases.reduce((count, row) => count + row.toolCalls, 0),
      timeMs: cases.reduce((elapsed, row) => elapsed + (row.timeMs ?? 0), 0),
    },
  };
}

const tableText = value => String(value).replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
const seconds = timeMs => timeMs === null ? '—' : (timeMs / 1000).toFixed(2) + ' s';

function markdownRow(row) {
  const { ok, failed, not_run: skipped } = row.turns;
  const failures = row.reasons.map(reason => reason.length > 360 ? reason.slice(0, 357) + '…' : reason);
  const cleanup = row.cleanupOk === null ? 'Unchecked' : row.cleanupOk ? 'Yes' : 'No';
  return '| ' + [row.id, row.engines.join(', '), [ok, failed, skipped].join(' / '), row.toolCalls,
    row.verdict, failures.join(' • '), cleanup, seconds(row.timeMs)].map(tableText).join(' | ') + ' |';
}

export function markdown({ cases, restart, summary }) {
  return [
    '# Sanaa Craft AI suite', '',
    '| Case | Engines and features | Turns OK / failed / skipped | Tool calls | Verdict | Reasons | Cleanup OK | Case time |',
    '| --- | --- | ---: | ---: | --- | --- | --- | ---: |',
    ...cases.map(markdownRow),
    '', '## Suite summary', '',
    summary.cases + ' cases · ' + summary.pass + ' pass · ' + summary.fail + ' fail · ' + summary.unclear + ' unclear.',
    summary.cleanupOk + ' cases matched baseline · ' + summary.toolCalls + ' tool calls · ' + seconds(summary.timeMs) + ' total case time.',
    restart?.trim() || 'Studio restarts recorded · 0.', '',
  ].join('\n');
}
