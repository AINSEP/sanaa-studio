#!/usr/bin/env node
// Reports whether a real OpenCode + SubQ run can work on this machine. It never calls a model.
import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const checks = [];
const add = (state, name, reason) => checks.push({ state, name, reason });
const binary = resolveOpencode(process.env);
add(binary ? 'PASS' : 'FAIL', 'opencode resolvable', binary ?? 'opencode is not on PATH; set OPENCODE_BIN to its executable');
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

// Mirrors Jini's resolver order: an explicit OPENCODE_BIN, then the binary and its fallback name on PATH.
function resolveOpencode(env) {
  if (env.OPENCODE_BIN) return env.OPENCODE_BIN;
  for (const name of ['opencode', 'opencode-cli']) {
    for (const directory of (env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
      const candidate = join(directory, name);
      try { accessSync(candidate, constants.X_OK); return candidate; } catch { /* keep looking */ }
    }
  }
  return undefined;
}

function run(binary, args) {
  return spawnSync(binary, args, { encoding: 'utf8', timeout: 5000 });
}

function checkAuth(binary) {
  const result = run(binary, ['auth', 'list']);
  // Only stdout carries the list; stderr notices that mention SubQ must not count.
  const sections = sectionsOf(stripVTControlCharacters(result.stdout ?? ''));
  if (!sections.parsed) return add('FAIL', 'SubQ under Credentials', '`opencode auth list` printed no Credentials section');
  if (sections.credentials.some(isSubQ)) return add('PASS', 'SubQ under Credentials', 'SubQ is signed in');
  if (sections.environment.some(isSubQ)) return add('FAIL', 'SubQ under Credentials', 'SubQ is only in Environment; run `opencode auth login` and choose SubQ');
  add('FAIL', 'SubQ under Credentials', 'SubQ is not listed; run `opencode auth login` and choose SubQ');
}

function checkModels(binary) {
  const result = run(binary, ['models']);
  const rows = ((result.stdout ?? '') + '\n' + (result.stderr ?? '')).split(/\r?\n/).map(line => line.trim());
  const listed = rows.includes('subq/subq-savant-1.4');
  add(listed ? 'PASS' : 'FAIL', 'subq/subq-savant-1.4 listed', listed ? '`opencode models` lists the pinned model' : 'not listed; sign in and update OpenCode');
}

function checkBypass(binary) {
  const help = run(binary, ['--help']).stdout ?? '';
  const flag = /--auto\b/.test(help) ? '--auto' : /--dangerously-skip-permissions\b/.test(help) ? '--dangerously-skip-permissions' : undefined;
  add('WARN', 'bypass flag', flag
    ? 'opencode supports ' + flag + ', but Jini 0.7.16 probes for a different flag; a Jini request is filed'
    : 'no permission-bypass flag found; a Jini request is filed');
}

function checkApiKey(env) {
  add(env.SUBQ_API_KEY ? 'WARN' : 'PASS', 'SUBQ_API_KEY present', env.SUBQ_API_KEY
    ? 'set, but Studio does not forward it; sign in with `opencode auth login`'
    : 'not set; sign in with `opencode auth login`');
}

// Same rules as parseOpencodeAuth in packages/chat-agent/src/inventory.ts: a box close or open, or an unindented
// plain heading, ends a section.
function sectionsOf(output) {
  const sections = { parsed: false, credentials: [], environment: [] };
  let current;
  for (const line of output.split(/\r?\n/)) {
    const heading = /^\s*[^\w\s]*\s*(Credentials|Environment)\b/i.exec(line);
    if (heading) {
      const credentials = heading[1].toLowerCase() === 'credentials';
      sections.parsed ||= credentials;
      current = credentials ? sections.credentials : sections.environment;
    } else if (/^\s*[└┌]|^[A-Za-z]/.test(line)) current = undefined;
    else current?.push(line);
  }
  return sections;
}

function isSubQ(line) { return /subq/i.test(line); }
