import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';
import { createNativeAgentRuntime, resolveAgentExecutable } from '@jini-ai/agent-runtime';
import type { ProviderStatus } from '@sanaa/contracts';
import { z } from 'zod';
import { loginEnvironment, opencodeConfiguredEnv } from './environment.js';

const exec = promisify(execFile);
import { models } from './profile.js';
type NativeId = keyof typeof models;
const enabled = ['claude', 'codex', 'opencode'] as const;
const claudeLogin = z.object({ loggedIn: z.boolean(), authMethod: z.string().optional() });
type Auth = ProviderStatus['auth'];

export function createInventory(base: NodeJS.ProcessEnv) {
  let last: Awaited<ReturnType<typeof scan>> | undefined;
  let pending: ReturnType<typeof scan> | undefined;
  let at = 0;
  return async function inventory({ refresh }: { refresh: boolean }) {
    if (!refresh && last && Date.now() - at < 60_000) return last;
    pending ??= scan(base).then(next => { last = next; at = Date.now(); return next; }).finally(() => { pending = undefined; });
    return pending;
  };
}

async function scan(base: NodeJS.ProcessEnv) {
  const env = await loginEnvironment(base);
  const runtime = createNativeAgentRuntime({ env });
  try {
    const providers = await Promise.all(enabled.map(id => status({ id, runtime, env })));
    return { providers: [...providers, await legacyGemini(env)], env };
  } finally { await runtime.dispose({}); }
}

async function status({ id, runtime, env }: { id: NativeId; runtime: ReturnType<typeof createNativeAgentRuntime>; env: NodeJS.ProcessEnv }): Promise<ProviderStatus> {
  const def = runtime.getAgentDef({ id });
  // Jini reads OPENCODE_BIN from configuredEnv and uses the definition's fallback binary names on PATH.
  const resolved = def ? resolveAgentExecutable({ def }, { env, configuredEnv: opencodeConfiguredEnv(env) }) : undefined;
  const binary = resolved ?? (id === 'opencode' ? undefined : await executable(def?.bin ?? id, env));
  if (!binary) return { id, installed: false, auth: 'unknown' };
  const auth = await providerAuth({ id, binary, args: def?.authProbe?.args, env });
  return { id, installed: true, auth, model: models[id] };
}

async function providerAuth({ id, binary, args, env }: { id: NativeId; binary: string; args?: readonly string[]; env: NodeJS.ProcessEnv }): Promise<Auth> {
  if (id === 'opencode') return opencodeStatus({ binary, env });
  // Use the published probe argv but distinguish subscription auth from a locally configured API key.
  return args ? subscriptionStatus({ id, binary, args, env }) : 'unknown';
}

async function probeOutput({ binary, args, env }: { binary: string; args: readonly string[]; env: NodeJS.ProcessEnv }) {
  try {
    const { stdout, stderr } = await exec(binary, [...args], { env, timeout: 5000, maxBuffer: 64_000, windowsHide: true });
    return { stdout, stderr };
  } catch (error) {
    const output = z.object({ stdout: z.string().optional(), stderr: z.string().optional(), code: z.unknown() }).safeParse(error);
    if (!output.success || typeof output.data.code !== 'number') return undefined;
    return { stdout: output.data.stdout ?? '', stderr: output.data.stderr ?? '' };
  }
}

async function subscriptionStatus({ id, binary, args, env }: { id: NativeId; binary: string; args: readonly string[]; env: NodeJS.ProcessEnv }): Promise<Auth> {
  const output = await probeOutput({ binary, args, env });
  if (!output) return 'unknown';
  return subscriptionFromOutput(id, id === 'claude' ? output.stdout : output.stdout + '\n' + output.stderr);
}

async function opencodeStatus({ binary, env }: { binary: string; env: NodeJS.ProcessEnv }): Promise<Auth> {
  const output = await probeOutput({ binary, args: ['auth', 'list'], env });
  // stderr carries warnings and update notices, never the list, so it must not count as a section entry.
  return output ? parseOpencodeAuth(output.stdout) : 'unknown';
}

/**
 * `opencode auth list` always prints a Credentials section and lists Environment entries only for keys it sees.
 * SubQ under Environment is an API key, which Studio never forwards (its environment drops SUBQ_API_KEY), so inside
 * Studio a signed-out owner usually has SubQ nowhere. Only a stored credential counts as signed in; output without a
 * Credentials section cannot be read and stays unknown.
 */
export function parseOpencodeAuth(output: string): Auth {
  const sections = authSections(stripVTControlCharacters(output));
  if (!sections.parsed) return 'unknown';
  return sections.credentials.some(isSubQ) ? 'signed-in' : 'signed-out';
}

function isSubQ(line: string) { return /subq/i.test(line); }

function authSections(output: string) {
  const sections = { parsed: false, credentials: [] as string[] };
  let inCredentials = false;
  for (const line of output.split(/\r?\n/)) {
    const heading = /^\s*[^\w\s]*\s*(Credentials|Environment)\b/i.exec(line);
    if (heading) {
      inCredentials = heading[1]?.toLowerCase() === 'credentials';
      sections.parsed ||= inCredentials;
    } else if (endsSection(line)) inCredentials = false;
    else if (inCredentials) sections.credentials.push(line);
  }
  return sections;
}

/** A box close or open (`└`, `┌`) or an unindented plain heading ends the current section. */
function endsSection(line: string) { return /^\s*[└┌]|^[A-Za-z]/.test(line); }

function subscriptionFromOutput(id: NativeId, output: string): Auth {
  if (id === 'codex') {
    if (/logged in using chatgpt/i.test(output)) return 'signed-in';
    return /not logged in|logged in using (?:an )?api key/i.test(output) ? 'signed-out' : 'unknown';
  }
  try {
    const login = claudeLogin.parse(JSON.parse(output));
    return login.loggedIn && login.authMethod === 'claude.ai' ? 'signed-in' : 'signed-out';
  } catch { return 'unknown'; }
}

async function legacyGemini(env: NodeJS.ProcessEnv): Promise<ProviderStatus> {
  return { id: 'gemini', installed: Boolean(await executable('gemini', env)), auth: 'unsupported' };
}
async function executable(name: string, env: NodeJS.ProcessEnv) {
  const names = process.platform === 'win32' ? [name + '.exe', name + '.cmd', name + '.bat'] : [name];
  const paths = (env.PATH ?? '').split(delimiter).map(path => path.replace(/^"|"$/g, '')).filter(isAbsolute);
  for (const path of paths) {
    for (const file of names) {
      const candidate = join(path, file);
      if (await access(candidate, constants.X_OK).then(() => true, () => false)) return candidate;
    }
  }
}
