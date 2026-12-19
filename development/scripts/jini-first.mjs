// Jini first: Sanaa keeps product glue; generic code belongs in Jini (AGENTS.md, "Jini first").
// Compares this branch (plus uncommitted and untracked files) with its base and fails when the change adds
// generic code that Jini already ships, or a generic piece Jini lacks, without a recorded gap spec.
// A comment never lets a finding through: an agent will add one and build the copy anyway (seen in the blind trial).
// The only pass for a real gap is an entry in development/jini-gaps.json **on the base branch**, and a PR that changes
// that file fails unless the owner or the Jini steward labels it `jini-gap-approved`.
// In CI the pull request body must also hold a `Jini check:` line.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const scope = /^(apps|features|packages)\/.+\.(ts|tsx|mts|mjs|js|jsx|json)$/;
const skip = /(^|\/)(tests?|fixtures|dist|node_modules)\//;
// Each rule names what Jini offers. `path` matches new files, `line` matches added code lines, `dep` matches dependency
// names added to a package.json; `uses` is the Jini import that shows a file wires Jini instead of copying it.
export const rules = [
  { id: 'csv-spreadsheet', jini: '@jini-ai/file-processor createFileReader (its base reader parses CSV; read/xlsx for Excel). Missing a delimiter or option? Ask Jini to add it',
    path: /csv|xlsx|spreadsheet|tabular/i, dep: /^(papaparse|csv-parse|csv-parser|fast-csv|xlsx|exceljs|d3-dsv)$/,
    line: /split\((['"`])\\?[,;\t|]\1\)/, uses: /@jini-ai\/file-processor/ },
  { id: 'scheduler', jini: '@jini-ai/daemon/scheduler, @jini-ai/infra/events/outbox createNodeOutboxScheduler, @jini-ai/sidecar/supervisor/node createNodeSupervisorScheduler',
    path: /cron|schedul|recurr|routine/i, dep: /^(node-cron|cron|node-schedule|croner|bree|agenda|toad-scheduler|later)$/,
    line: /\bsetInterval\(|\bcron\b|\bRRULE\b/i, uses: /@jini-ai\/(daemon|infra|sidecar|core)/ },
  { id: 'voice', jini: '@jini-ai/voice/react PushToTalkMicButton, usePushToTalk, useComposerVoiceInput',
    path: /voice|push-?to-?talk|microphone|\bmic\b|dictat|speech/i, dep: /^(recordrtc|mic-recorder.*|react-media-recorder|vosk.*)$/,
    line: /getUserMedia|\bMediaRecorder\b|SpeechRecognition|createMediaStreamSource/, uses: /@jini-ai\/voice/ },
  { id: 'chat-notify-connector', jini: '@jini-ai/integrations/webhooks: outbound delivery with retries and signing (startWebhookDeliveryWorker); @jini-ai/connectors/tools for connected apps',
    path: /slack|discord|teams|webhook|notif|mailer|email/i, dep: /^(@slack\/.+|nodemailer|twilio|discord\.js|@sendgrid\/.+|resend|postmark)$/,
    line: /hooks\.slack\.com|slack\.com\/api|discord(app)?\.com\/api\/webhooks|\bxox[abp]-|smtp:\/\//, uses: /@jini-ai\/(integrations|connectors)/ },
  { id: 'oauth', jini: '@jini-ai/oauth createPkcePair; @jini-ai/connectors/mcp for connector sign-in',
    path: /oauth|pkce/i, dep: /^(openid-client|simple-oauth2|oauth4webapi|passport.*)$/, line: /code_verifier|code_challenge|authorization_code/, uses: /@jini-ai\/(oauth|connectors)/ },
  { id: 'sse', jini: '@jini-ai/http-kit createSseChannel', path: /\bsse\b|event-?stream/i, line: /text\/event-stream/, uses: /@jini-ai\/http-kit/ },
  { id: 'undo', jini: '@jini-ai/core CommandHistoryRecorder', path: /undo|redo/i, line: /\b(undoStack|redoStack)\b/, uses: /@jini-ai\/core/ },
  { id: 'charts', jini: '@jini-ai/ui charts, @jini-ai/agent-plugins/charts-recharts or charts-echarts',
    dep: /^(recharts|echarts|chart\.js|d3|plotly\.js|apexcharts|victory)$/ },
  { id: 'documents', jini: '@jini-ai/file-processor createFileReader, @jini-ai/file-processor/write/pdf pdfExporter',
    dep: /^(pdf-lib|pdfkit|pdfjs-dist|mammoth|docx|pdf-parse|jspdf)$/ },
  { id: 'search', jini: '@jini-ai/search createSearchService', dep: /^(lunr|flexsearch|minisearch|fuse\.js|elasticlunr)$/ },
  { id: 'calendar', jini: '@jini-ai/agent-plugins/calendar', path: /calendar/i, dep: /^(rrule|ical\.js|ical-generator|node-ical)$/ },
  { id: 'process', jini: '@jini-ai/node-adapters/process createSpawnPort (Sanaa\'s own runner is apps/server/src/adapters/process.ts)',
    line: /from ['"](node:)?child_process['"]|require\(['"](node:)?child_process['"]\)/, uses: /@jini-ai\/node-adapters/ },
  { id: 'sqlite', jini: '@jini-ai/db', dep: /^(better-sqlite3|sqlite3|sql\.js|kysely|drizzle-orm|knex)$/ },
  { id: 'retry', jini: '@jini-ai/infra/events/outbox retries', dep: /^(p-retry|async-retry|retry|exponential-backoff)$/ },
];

const gapsFile = 'development/jini-gaps.json';
const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const listed = text => text.split('\n').filter(Boolean);

// Added lines per file from a `git diff --unified=0`.
function addedLines(diff) {
  const added = new Map();
  let file = '';
  for (const text of diff.split('\n')) {
    if (text.startsWith('+++ ')) file = text.startsWith('+++ b/') ? text.slice(6) : '';
    else if (file && text.startsWith('+')) added.set(file, [...(added.get(file) ?? []), text.slice(1)]);
  }
  return added;
}

export function changes(base) {
  const from = git(['merge-base', base, 'HEAD']).trim();
  const added = addedLines(git(['diff', '--unified=0', '--no-color', from]));
  const created = new Set(listed(git(['diff', '--name-only', '--diff-filter=A', from])));
  for (const path of listed(git(['ls-files', '--others', '--exclude-standard'])).filter(existsSync)) {
    created.add(path);
    added.set(path, readFileSync(path, 'utf8').split('\n'));
  }
  return { added, created };
}

const comment = /^\s*(\/\/|\/?\*|#)/;
const importLine = /\bfrom\s+['"]|import\(/;
const dependencyName = line => /^\s*"([^"]+)":\s*"/.exec(line)?.[1];

function dependencyHits(rule, lines) {
  if (!rule.dep) return [];
  return lines.map(dependencyName).filter(dep => dep && rule.dep.test(dep)).map(dep => `dependency ${dep}`);
}

// A file that imports the Jini entry point for this rule is wiring Jini, not copying it.
function codeHits(rule, file) {
  if (rule.uses && file.lines.some(line => importLine.test(line) && rule.uses.test(line))) return [];
  const hits = rule.path && file.isNew && rule.path.test(file.path.replace(/^.*?\/src\//, '')) ? ['new file name'] : [];
  if (!rule.line) return hits;
  return [...hits, ...file.lines.filter(line => !comment.test(line) && rule.line.test(line)).map(line => line.trim().slice(0, 100))];
}

const inScope = path => scope.test(path) && !skip.test(path);

export function findings({ added, created }, approved = new Set()) {
  const found = [];
  for (const [path, lines] of [...added].filter(([path]) => inScope(path))) {
    const file = { path, lines, isNew: created.has(path) };
    for (const rule of rules) {
      const hits = path.endsWith('package.json') ? dependencyHits(rule, lines) : codeHits(rule, file);
      if (hits.length) found.push({ path, rule, hits: [...new Set(hits)].slice(0, 3), gap: approved.has(path) });
    }
  }
  return found;
}

function pullRequest() {
  const event = process.env.GITHUB_EVENT_PATH;
  if (!event || !existsSync(event)) return undefined;
  return JSON.parse(readFileSync(event, 'utf8')).pull_request ?? undefined;
}

// Approved gaps: { "<path>": "<Jini issue or spec>" }, read from the base branch, never from the change itself.
function approvedGaps(base) {
  try { return new Set(Object.keys(JSON.parse(git(['show', `${base}:${gapsFile}`])))); } catch { return new Set(); }
}

function baseRef() {
  if (process.env.JINI_FIRST_BASE) return process.env.JINI_FIRST_BASE;
  return process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : 'origin/main';
}

const say = text => process.stdout.write(`${text}\n`);

// Pull-request checks: a gap-list edit needs the label, and the body needs a `Jini check:` line. Outside CI there is no PR.
function pullRequestProblems(change) {
  const pull = pullRequest();
  if (pull === undefined) return 0;
  const labels = (pull.labels ?? []).map(label => label.name);
  let problems = 0;
  if (change.added.has(gapsFile) && !labels.includes('jini-gap-approved')) {
    say(`FAIL ${gapsFile} changed without the jini-gap-approved label (the owner or the Jini steward adds it).`);
    problems += 1;
  }
  if (!/^\s*\**Jini check:\**\s*\S/im.test(pull.body ?? '')) {
    say('FAIL pull request body has no "Jini check:" line (what Jini offers for this change, or the gap spec sent).');
    problems += 1;
  }
  return problems;
}

function run() {
  const base = baseRef();
  const change = changes(base);
  const found = findings(change, approvedGaps(base));
  for (const item of found) say(`${item.gap ? 'approved gap' : 'FAIL'} ${item.path} [${item.rule.id}]\n  ${item.hits.join('\n  ')}\n  Jini: ${item.rule.jini}`);
  const errors = found.filter(item => !item.gap).length;
  if (errors + pullRequestProblems(change) === 0) return say(`Jini first passed (${found.length} approved gap(s), compared with ${base}).`);
  say(`\nJini first: ${errors} generic piece(s) added in Sanaa. Wire the Jini entry point named above through a Sanaa port. `
    + 'If Jini lacks it or misses an option, do not build it here, not even with a comment: take it out, send Jini a one-line spec, '
    + 'and wait for Jini to ship it (or for the owner to approve a development/jini-gaps.json entry).\n'
    + 'Before writing generic code, read Jini CAPABILITIES.md ("Looking for X?").');
  process.exitCode = 1;
}

if (import.meta.main) run();
