import { stripVTControlCharacters } from 'node:util';
import { createNativeAgentRuntime, resolveAgentExecutable, resolveOnPath, type AuthOnlyDiscoveryOptions } from '@jini-ai/agent-runtime';
import { createCliProbeCache, createCliProbeQueue } from '@jini-ai/agent-runtime/cli-probe-cache';
import { SessionLost, type ProviderStatus } from '@sanaa/contracts';
import { z } from 'zod';
import { loginEnvironment, opencodeConfiguredEnv } from './environment.js';
import { externalDriver, type ExternalDriverEnvironment } from './external-driver.js';

import { models } from './profile.js';
type NativeId = keyof typeof models;
const enabled = ['claude', 'codex', 'opencode'] as const;
const claudeLogin = z.object({ loggedIn: z.boolean(), authMethod: z.string().optional() });
type Auth = ProviderStatus['auth'];
const providerAuth = { ok: 'signed-in', missing: 'signed-out', unknown: 'unknown' } as const;

const keptFor = 60_000;
type Scan = Awaited<ReturnType<typeof scan>>;
/** A scan as the cache keeps it: when it ended, and how many turns had failed when it started. */
type Kept = Scan & { at: number; since: number };

/**
 * Jini's probe cache keeps the last scan for 60 seconds. A chat turn (`turn` names its CLI) does not wait for a newer
 * one while the last scan has that CLI installed and signed in: the cache refreshes behind it and the CLI reports its
 * own sign-out. Otherwise the turn waits, so someone who has just signed in is not refused. After a turn fails in the
 * CLI, the next one also waits, for a scan started after that failure: it may have been a sign-out the CLI did not name.
 *
 * Known limit: if the owner switches a CLI from subscription to API-key sign-in, one turn can still start on the old
 * scan (and use the key) before the refresh refuses the next.
 */
export function createInventory(base: NodeJS.ProcessEnv, { driver, scanner = scan }: {
  driver?: ExternalDriverEnvironment; scanner?(base: NodeJS.ProcessEnv, driver?: ExternalDriverEnvironment): Promise<Scan>;
} = {}) {
  let failures = 0;
  // The cache swallows a failed scan and does not say what a running one started after, so the probe notes both.
  let running: number | undefined;
  let failed: { error: unknown } | undefined;
  async function probe(): Promise<Kept> {
    const since = running = failures;
    failed = undefined;
    try {
      return { ...await scanner(base, driver), since, at: Date.now() };
    } catch (error) {
      failed = { error };
      throw error;
    } finally { running = undefined; }
  }
  const cache = createCliProbeCache<Kept | undefined>({ initial: () => undefined, probe, probeQueue: createCliProbeQueue() },
    { expiresAt: ({ snapshot }) => (snapshot?.at ?? 0) + keptFor, retryAfterMs: 0 });
  async function inventory({ refresh, turn }: { refresh: boolean; turn?: ProviderStatus['id'] }): Promise<Scan> {
    const kept = await cache.read({});
    if (!refresh && kept && usable(kept, turn)) return kept;
    // Join the running scan, unless it started before the last failed turn: then one more is queued behind it.
    await cache.read({ force: !cache.isPending({}) || (running ?? failures) < failures });
    await cache.settled({});
    if (failed) throw failed.error;
    return (await cache.read({}))!;
  }
  function usable(kept: Kept, turn: ProviderStatus['id'] | undefined) {
    // The external driver has nothing to sign in to: any scan will do, for its environment.
    if (turn === externalDriver) return true;
    return turn ? kept.since >= failures && ready(kept, turn) : Date.now() - kept.at < keptFor;
  }
  /**
   * `started`: the turn reached the CLI. A stopped reply, a refusal before that, or a lost session (retried at once)
   * says nothing about sign-in.
   */
  function turnFailed({ started, cancelled, error }: { started: boolean; cancelled: boolean; error: unknown }) {
    if (started && !cancelled && !(error instanceof SessionLost)) failures += 1;
  }
  return Object.assign(inventory, { turnFailed });
}

function ready({ providers }: Scan, id: ProviderStatus['id']) {
  return providers.some(entry => entry.id === id && entry.installed && entry.auth === 'signed-in');
}

async function scan(base: NodeJS.ProcessEnv, driver?: ExternalDriverEnvironment) {
  const env = await loginEnvironment(base);
  const runtime = createNativeAgentRuntime({ env });
  try {
    const providers = await Promise.all(enabled.map(id => status({ id, runtime, env })));
    // The driver has nothing to install or sign in to. It stays last, so a signed-in CLI is preferred.
    const offered: ProviderStatus[] = driver ? [{ id: externalDriver, installed: true, auth: 'signed-in' }] : [];
    return { providers: [...providers, legacyGemini(env), ...offered], env };
  } finally { await runtime.dispose({}); }
}

async function status({ id, runtime, env }: { id: NativeId; runtime: ReturnType<typeof createNativeAgentRuntime>; env: NodeJS.ProcessEnv }): Promise<ProviderStatus> {
  const def = runtime.getAgentDef({ id });
  // Jini reads OPENCODE_BIN from configuredEnv and uses the definition's fallback binary names on PATH.
  const resolved = def ? resolveAgentExecutable({ def }, { env, configuredEnv: opencodeConfiguredEnv(env) }) : undefined;
  const binary = resolved ?? (id === 'opencode' ? undefined : resolveOnPath({ bin: def?.bin ?? id }, { env, pathOnly: true }));
  if (!binary) return { id, installed: false, auth: 'unknown' };
  const [agent] = await runtime.detectAgents({ agentIds: [id] }, {
    preferredAgentIds: [id],
    env,
    discoveryPolicy: {
      admitAgent: () => true,
      allowProbe: ({ stage }) => stage === 'auth',
      missingVersion: () => 'allow-invocable',
    },
    modelContextByAgent: { [id]: { executable: binary, cwd: process.cwd(), env } },
    authOnly,
  });
  const auth = providerAuth[agent?.authStatus ?? 'unknown'];
  return { id, installed: true, auth, model: models[id] };
}

const authOnly: AuthOnlyDiscoveryOptions = {
  argsByAgent: { opencode: ['auth', 'list'] },
  timeoutMs: 5000,
  maxBuffer: 64_000,
  unknownOnNoExitCode: true,
  direct: true,
  killSignal: 'SIGTERM',
  classify({ agentId, stdout, stderr }) {
    const output = stdout.trim();
    // OpenCode's stderr contains warnings and update notices, never credentials.
    const auth = agentId === 'opencode' ? parseOpencodeAuth(output) :
      subscriptionFromOutput(agentId, agentId === 'claude' ? output : output + '\n' + stderr.trim());
    return { status: auth === 'signed-in' ? 'ok' : auth === 'signed-out' ? 'missing' : 'unknown' };
  },
};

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

function subscriptionFromOutput(id: string, output: string): Auth {
  if (id === 'codex') {
    if (/logged in using chatgpt/i.test(output)) return 'signed-in';
    return /not logged in|logged in using (?:an )?api key/i.test(output) ? 'signed-out' : 'unknown';
  }
  try {
    const login = claudeLogin.parse(JSON.parse(output));
    return login.loggedIn && login.authMethod === 'claude.ai' ? 'signed-in' : 'signed-out';
  } catch { return 'unknown'; }
}

function legacyGemini(env: NodeJS.ProcessEnv): ProviderStatus {
  return { id: 'gemini', installed: Boolean(resolveOnPath({ bin: 'gemini' }, { env, pathOnly: true })), auth: 'unsupported' };
}
