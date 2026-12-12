#!/usr/bin/env node
// Reports whether a real OpenCode + SubQ run can work on this machine. It never calls a model.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

// The variables Studio lets reach a CLI: the allowlist in packages/chat-agent/src/environment.ts. API keys such as
// SUBQ_API_KEY are dropped, so a check run with them would PASS where Studio fails.
const studioKeys = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'USER', 'LOGNAME', 'SHELL', 'SystemRoot', 'windir', 'ComSpec',
  'PATHEXT', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME'];
const studioEnv = Object.fromEntries(studioKeys.filter(key => Object.hasOwn(process.env, key)).map(key => [key, process.env[key]]));

const checks = [];
const add = (state, name, reason) => checks.push({ state, name, reason });
const binary = resolveOpencode(process.env);
add(binary ? 'PASS' : 'FAIL', 'opencode resolvable', binary ?? 'neither opencode-cli nor opencode is an executable on PATH');
checkOverride(process.env, binary);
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

// Jini's resolver (`resolveAgentExecutable`) is not importable here: it is a dependency of packages/chat-agent only.
// This follows its PATH order for the OpenCode definition: `opencode-cli`, then `opencode`. Jini also searches a few
// user toolchain folders, so this can miss a binary Studio would find, never the reverse.
function resolveOpencode(env) {
  for (const name of ['opencode-cli', 'opencode']) {
    for (const directory of (env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
      const candidate = join(directory, name);
      if (executable(candidate)) return candidate;
    }
  }
  return undefined;
}

// Studio's CLI environment allowlist drops OPENCODE_BIN, so Studio never launches it; report what it would do.
function checkOverride(env, binary) {
  if (!env.OPENCODE_BIN) return;
  if (!executable(env.OPENCODE_BIN)) return add('FAIL', 'OPENCODE_BIN executable', 'OPENCODE_BIN is set but is not an executable file: ' + env.OPENCODE_BIN);
  add('WARN', 'OPENCODE_BIN executable', 'Studio ignores OPENCODE_BIN and uses PATH' + (binary ? ' (' + binary + ')' : '; put opencode on PATH'));
}

function executable(path) {
  try { accessSync(path, constants.X_OK); return statSync(path).isFile(); } catch { return false; }
}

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
  const help = run(binary, ['--help']).stdout ?? '';
  const flag = /--auto\b/.test(help) ? '--auto' : /--dangerously-skip-permissions\b/.test(help) ? '--dangerously-skip-permissions' : undefined;
  add('WARN', 'bypass flag', flag
    ? 'opencode supports ' + flag + ', but Jini 0.7.16 probes for a different flag; a Jini request is filed'
    : 'no permission-bypass flag found; a Jini request is filed');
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
