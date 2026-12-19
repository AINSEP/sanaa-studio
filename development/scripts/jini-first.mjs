// Jini first: Sanaa keeps product glue; generic code belongs in Jini (AGENTS.md, "Jini first").
// Compares this branch (plus uncommitted and untracked files) with its base and fails when the change adds
// generic code that Jini already ships, or a generic piece Jini lacks, without a recorded gap spec.
// A file is allowed when its added lines carry `jini-gap: <one-line spec for Jini>`; the spec then goes to Jini.
// In CI the pull request body must also hold a `Jini check:` line.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const scope = /^(apps|features|packages)\/.+\.(ts|tsx|mts|mjs|js|jsx|json)$/;
const skip = /(^|\/)(tests?|fixtures|dist|node_modules)\//;
// Each rule names what Jini offers (or that Jini lacks it). `path` matches new files, `line` matches added code lines,
// `dep` matches dependency names added to a package.json.
export const rules = [
  { id: 'csv-spreadsheet', jini: 'Jini lacks CSV import: send a gap spec (file-processor reads PDF, Word and Excel: createFileReader)',
    path: /csv|xlsx|spreadsheet|tabular/i, dep: /^(papaparse|csv-parse|csv-parser|fast-csv|xlsx|exceljs|d3-dsv)$/,
    line: /text\/csv|\.csv\b|split\((['"`])\\?[,;\t]\1\)/ },
  { id: 'scheduler', jini: '@jini-ai/daemon/scheduler, @jini-ai/infra/events/outbox createNodeOutboxScheduler, @jini-ai/sidecar/supervisor/node createNodeSupervisorScheduler',
    path: /cron|schedul|recurr|routine/i, dep: /^(node-cron|cron|node-schedule|croner|bree|agenda|toad-scheduler|later)$/,
    line: /\bsetInterval\(|\bcron\b|\bRRULE\b/i },
  { id: 'voice', jini: '@jini-ai/voice/react PushToTalkMicButton, usePushToTalk, useComposerVoiceInput',
    path: /voice|push-?to-?talk|microphone|\bmic\b|dictat|speech/i, dep: /^(recordrtc|mic-recorder.*|react-media-recorder|vosk.*)$/,
    line: /getUserMedia|\bMediaRecorder\b|SpeechRecognition|createMediaStreamSource/ },
  { id: 'chat-notify-connector', jini: '@jini-ai/connectors/tools find_connector and connect_connector; @jini-ai/integrations/webhooks startWebhookDeliveryWorker',
    path: /slack|discord|teams|webhook|notif|mailer|email/i, dep: /^(@slack\/.+|nodemailer|twilio|discord\.js|@sendgrid\/.+|resend|postmark)$/,
    line: /hooks\.slack\.com|slack\.com\/api|discord(app)?\.com\/api\/webhooks|\bxox[abp]-|smtp:\/\// },
  { id: 'oauth', jini: '@jini-ai/oauth createPkcePair; @jini-ai/connectors/mcp for connector sign-in',
    path: /oauth|pkce/i, dep: /^(openid-client|simple-oauth2|oauth4webapi|passport.*)$/, line: /code_verifier|code_challenge|authorization_code/ },
  { id: 'sse', jini: '@jini-ai/http-kit createSseChannel', path: /\bsse\b|event-?stream/i, line: /text\/event-stream/ },
  { id: 'undo', jini: '@jini-ai/core CommandHistoryRecorder', path: /undo|redo/i, line: /\b(undoStack|redoStack)\b/ },
  { id: 'charts', jini: '@jini-ai/ui charts, @jini-ai/agent-plugins/charts-recharts or charts-echarts',
    dep: /^(recharts|echarts|chart\.js|d3|plotly\.js|apexcharts|victory)$/ },
  { id: 'documents', jini: '@jini-ai/file-processor createFileReader, @jini-ai/file-processor/write/pdf pdfExporter',
    dep: /^(pdf-lib|pdfkit|pdfjs-dist|mammoth|docx|pdf-parse|jspdf)$/ },
  { id: 'search', jini: '@jini-ai/search createSearchService', dep: /^(lunr|flexsearch|minisearch|fuse\.js|elasticlunr)$/ },
  { id: 'calendar', jini: '@jini-ai/agent-plugins/calendar', path: /calendar/i, dep: /^(rrule|ical\.js|ical-generator|node-ical)$/ },
  { id: 'process', jini: '@jini-ai/node-adapters/process createSpawnPort (Sanaa\'s own runner is apps/server/src/adapters/process.ts)',
    line: /from ['"](node:)?child_process['"]|require\(['"](node:)?child_process['"]\)/ },
  { id: 'sqlite', jini: '@jini-ai/db', dep: /^(better-sqlite3|sqlite3|sql\.js|kysely|drizzle-orm|knex)$/ },
  { id: 'retry', jini: '@jini-ai/infra/events/outbox retries', dep: /^(p-retry|async-retry|retry|exponential-backoff)$/ },
];

const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

export function changes(base) {
  const from = git(['merge-base', base, 'HEAD']).trim();
  const added = new Map();
  const created = new Set(git(['diff', '--name-only', '--diff-filter=A', from]).split('\n').filter(Boolean));
  let file = '';
  for (const text of git(['diff', '--unified=0', '--no-color', from]).split('\n')) {
    if (text.startsWith('+++ ')) { file = text.startsWith('+++ b/') ? text.slice(6) : ''; continue; }
    if (file && text.startsWith('+')) added.set(file, [...(added.get(file) ?? []), text.slice(1)]);
  }
  for (const path of git(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)) {
    if (!existsSync(path)) continue;
    created.add(path);
    added.set(path, readFileSync(path, 'utf8').split('\n'));
  }
  return { added, created };
}

const comment = /^\s*(\/\/|\/?\*|#)/;
export function findings({ added, created }) {
  const found = [];
  for (const [path, lines] of added) {
    if (!scope.test(path) || skip.test(path)) continue;
    const gap = lines.some(line => /jini-gap:\s*\S{3,}/.test(line));
    const isPackage = path.endsWith('package.json');
    for (const rule of rules) {
      const hits = [];
      if (rule.path && created.has(path) && rule.path.test(path.replace(/^.*?\/src\//, ''))) hits.push('new file name');
      for (const line of lines) {
        if (isPackage) {
          const dep = /^\s*"([^"]+)":\s*"/.exec(line)?.[1];
          if (dep && rule.dep?.test(dep)) hits.push(`dependency ${dep}`);
        } else if (rule.line && !comment.test(line) && rule.line.test(line)) hits.push(line.trim().slice(0, 100));
      }
      if (hits.length) found.push({ path, rule, hits: [...new Set(hits)].slice(0, 3), gap });
    }
  }
  return found;
}

function prBody() {
  const event = process.env.GITHUB_EVENT_PATH;
  if (!event || !existsSync(event)) return undefined;
  return JSON.parse(readFileSync(event, 'utf8')).pull_request?.body ?? undefined;
}

function run() {
  const base = process.env.JINI_FIRST_BASE ?? (process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : 'origin/main');
  const found = findings(changes(base));
  const errors = found.filter(item => !item.gap);
  for (const item of found) {
    process.stdout.write(`${item.gap ? 'gap noted' : 'FAIL'} ${item.path} [${item.rule.id}]\n  ${item.hits.join('\n  ')}\n  Jini: ${item.rule.jini}\n`);
  }
  const body = prBody();
  const missingLine = body !== undefined && !/^\s*\**Jini check:\**\s*\S/im.test(body);
  if (missingLine) process.stdout.write('FAIL pull request body has no "Jini check:" line (what Jini offers for this change, or the gap spec sent).\n');
  if (errors.length || missingLine) {
    process.stdout.write(`\nJini first: ${errors.length} generic piece(s) added in Sanaa. Wire the Jini entry point named above through a Sanaa port, `
      + 'or, if Jini lacks it, do not build it here: add `jini-gap: <one-line spec>` in the file and send the spec to Jini.\n'
      + 'Before writing generic code, read Jini CAPABILITIES.md ("Looking for X?").\n');
    process.exitCode = 1;
  } else process.stdout.write(`Jini first passed (${found.length} gap(s) noted, compared with ${base}).\n`);
}

if (import.meta.main) run();
