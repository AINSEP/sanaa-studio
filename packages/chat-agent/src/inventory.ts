import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { createNativeAgentRuntime } from '@jini-ai/agent-runtime';
import type { ProviderStatus } from '@sanaa/contracts';
import { z } from 'zod';
import { loginEnvironment } from './environment.js';

const exec = promisify(execFile);
import type { models } from './profile.js';
type NativeId = keyof typeof models;
const enabled = ['claude', 'codex'] as const;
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
  // Use the published probe argv but distinguish subscription auth from a locally configured API key.
  const binary = await executable(def?.bin ?? id, env);
  if (!binary) return { id, installed: false, auth: 'unknown' };
  const args = def?.authProbe?.args;
  const auth = args ? await subscriptionStatus({ id, binary, args, env }) : 'unknown';
  return { id, installed: true, auth };
}

async function subscriptionStatus({ id, binary, args, env }: { id: NativeId; binary: string; args: readonly string[]; env: NodeJS.ProcessEnv }): Promise<Auth> {
  try {
    const { stdout, stderr } = await exec(binary, [...args], { env, timeout: 5000, maxBuffer: 64_000, windowsHide: true });
    return subscriptionFromOutput(id, id === 'claude' ? stdout : stdout + '\n' + stderr);
  } catch (error) {
    const output = z.object({ stdout: z.string().optional(), stderr: z.string().optional(), code: z.unknown() }).safeParse(error);
    if (!output.success || typeof output.data.code !== 'number') return 'unknown';
    return subscriptionFromOutput(id, id === 'claude' ? output.data.stdout ?? '' : (output.data.stdout ?? '') + '\n' + (output.data.stderr ?? ''));
  }
}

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
