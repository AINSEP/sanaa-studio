#!/usr/bin/env node
// Reports whether a real OpenCode + SubQ run can work on this machine. It never calls a model.
import { spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { baseEnvironment, inspectOpencodeExecutable, loginEnvironment } from '../../packages/chat-agent/src/environment.ts';

const studioEnv = await loginEnvironment(baseEnvironment(process.env));

const checks = [];
const add = (state, name, reason) => checks.push({ state, name, reason });
const { selectedPath: binary, configuredOverridePath: override } = inspectOpencodeExecutable(studioEnv);
add(binary ? 'PASS' : 'FAIL', 'opencode resolvable', binary ?? 'Studio could not find an executable opencode-cli or opencode');
if (override) add('PASS', 'OPENCODE_BIN executable', 'Studio uses the configured executable');
else if (process.env.OPENCODE_BIN) add('WARN', 'OPENCODE_BIN executable', 'Studio requires an absolute path to an executable file and falls back to PATH');
if (binary) {
  checkAuth(binary);
  checkModels(binary);
  checkBypass(binary);
} else {
  add('FAIL', 'SubQ under Credentials', 'cannot read `opencode auth list` without opencode');
  add('FAIL', 'subq/subq-savant-1.4 listed', 'cannot run `opencode models` without opencode');
  add('WARN', 'bypass flag', 'cannot inspect `opencode --help` without opencode');
}
checkApiKey(process.env);
for (const check of checks) console.log(check.state.padEnd(4) + ' ' + check.name + ' - ' + check.reason);
if (checks.some(check => check.state === 'FAIL')) process.exitCode = 1;

function run(binary, args) {
  return spawnSync(binary, args, { encoding: 'utf8', timeout: 5000, env: studioEnv });
}

function checkAuth(binary) {
  const result = run(binary, ['auth', 'list']);
  // Only stdout carries the list; stderr notices that mention SubQ must not count.
  const sections = sectionsOf(stripVTControlCharacters(result.stdout ?? ''));
  if (!sections.parsed) return add('FAIL', 'SubQ under Credentials', '`opencode auth list` printed no Credentials section');
  if (sections.credentials.some(isSubQ)) return add('PASS', 'SubQ under Credentials', 'SubQ is signed in');
  add('FAIL', 'SubQ under Credentials', 'SubQ is not listed; run `opencode auth login` and choose SubQ');
}

function checkModels(binary) {
  const result = run(binary, ['models']);
  const rows = stripVTControlCharacters(result.stdout ?? '').split(/\r?\n/).map(line => line.trim());
  const listed = rows.includes('subq/subq-savant-1.4');
  add(listed ? 'PASS' : 'FAIL', 'subq/subq-savant-1.4 listed', listed ? '`opencode models` lists the pinned model' : 'not listed; sign in and update OpenCode');
}

function checkBypass(binary) {
  // Jini probes `run --help`; opencode prints help on stderr.
  const result = run(binary, ['run', '--help']);
  const help = (result.stdout ?? '') + (result.stderr ?? '');
  if (/--dangerously-skip-permissions\b/.test(help)) return add('PASS', 'bypass flag', 'opencode run supports the flag Jini uses');
  add('WARN', 'bypass flag', /--auto\b/.test(help)
    ? 'opencode run offers --auto, but Jini looks for --dangerously-skip-permissions, so turns run without the bypass'
    : 'opencode run lists no permission-bypass flag, so turns run without the bypass');
}

// Presence only: the value is never read or printed.
function checkApiKey(env) {
  const present = Object.hasOwn(env, 'SUBQ_API_KEY');
  add(present ? 'WARN' : 'PASS', 'SUBQ_API_KEY present', present
    ? 'set, but Studio does not forward it; sign in with `opencode auth login`'
    : 'not set; sign in with `opencode auth login`');
}

// Same rules as parseOpencodeAuth in packages/chat-agent/src/inventory.ts: a box close or open, or an unindented
// plain heading, ends a section.
function sectionsOf(output) {
  const sections = { parsed: false, credentials: [] };
  let current;
  for (const line of output.split(/\r?\n/)) {
    const heading = /^\s*[^\w\s]*\s*(Credentials|Environment)\b/i.exec(line);
    if (heading) {
      const credentials = heading[1].toLowerCase() === 'credentials';
      sections.parsed ||= credentials;
      current = credentials ? sections.credentials : undefined;
    } else if (/^\s*[└┌]|^[A-Za-z]/.test(line)) current = undefined;
    else current?.push(line);
  }
  return sections;
}

function isSubQ(line) { return /subq/i.test(line); }
