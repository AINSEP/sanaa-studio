import { stripVTControlCharacters } from 'node:util';
import { createNativeAgentRuntime, resolveAgentExecutable, resolveOnPath, type AuthOnlyDiscoveryOptions } from '@jini-ai/agent-runtime';
import { createCliProbeCache, createCliProbeQueue } from '@jini-ai/agent-runtime/cli-probe-cache';
import { SessionLost, type ProviderId, type ProviderStatus } from '@sanaa/contracts';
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
/** A scan, or what a running one knows so far: its number, and how many turns had failed when it started. */
type Marked = Scan & { number: number; since: number };
/** A scan as the cache keeps it: also when it ended. */
type Kept = Marked & { at: number };
/** The CLI to check before the others, and where to tell what is known once it has answered. */
type Lead = { first?: ProviderId; publish(scan: Scan): void };

/**
 * Jini's probe cache keeps the last scan for 60 seconds. A chat turn (`turn` names its CLI) does not wait for a newer
 * one while the last scan has that CLI installed and signed in: the cache refreshes behind it and the CLI reports its
 * own sign-out. Otherwise the turn waits, so someone who has just signed in is not refused: until the running scan
 * shows its CLI installed and signed in, or else until that scan ends. After a turn fails in the CLI, only a scan
 * started after that failure counts: it may have been a sign-out the CLI did not name.
 *
 * Known limit: if the owner switches a CLI from subscription to API-key sign-in, one turn can still start on the old
 * scan (and use the key) before the refresh refuses the next.
 *
 * A recheck (`refresh`) is answered only by a scan started after it was asked for: a running one may have checked a
 * CLI before the owner signed in or out.
 */
export function createInventory(base: NodeJS.ProcessEnv, { driver, scanner = scan }: {
  driver?: ExternalDriverEnvironment; scanner?(base: NodeJS.ProcessEnv, driver: ExternalDriverEnvironment | undefined, lead: Lead): Promise<Scan>;
} = {}) {
  let failures = 0;
  let scans = 0;
  // The owner's selected CLI, as last told. It outlasts the call, so a scan started without it still checks it first.
  let chosen: Lead['first'];
  const early = createEarlyAnswers();
  // The cache swallows a failed scan and does not say what a running one started after, so the probe notes both.
  let running: number | undefined;
  let failed: { error: unknown } | undefined;
  async function probe(): Promise<Kept> {
    const since = running = failures;
    const number = ++scans;
    failed = undefined;
    try {
      const lead = { first: chosen, publish: (known: Scan) => early.publish({ ...known, number, since }) };
      return { ...await scanner(base, driver, lead), number, since, at: Date.now() };
    } catch (error) {
      failed = { error };
      throw error;
    } finally { running = undefined; early.clear(); }
  }
  const cache = createCliProbeCache<Kept | undefined>({ initial: () => undefined, probe, probeQueue: createCliProbeQueue() },
    { expiresAt: ({ snapshot }) => (snapshot?.at ?? 0) + keptFor, retryAfterMs: 0 });
  type Ask = { refresh: boolean; turn?: ProviderStatus['id']; first?: Lead['first']; early?: boolean };
  async function inventory({ refresh, turn, first, early: soon }: Ask): Promise<Scan> {
    chosen = first ?? turn ?? chosen;
    // A recheck does not read first: that could start a background scan it would then have to queue behind.
    const kept = refresh ? undefined : await cache.read({});
    // A scan under way is newer than the kept one, so only a turn answers from the kept one meanwhile.
    if (kept && usable(kept, turn) && (turn || running === undefined)) return kept;
    const older = refresh ? scans : 0;
    const scanned = refresh ? recheck : whole;
    // The external driver has nothing to sign in to, so its turn takes the whole scan.
    if (turn ? turn === externalDriver : !soon) return scanned();
    // A turn must not be refused on a row that is still being checked, so only a signed-in one answers it early.
    return early.orWhole(scanned, known => known.number > older && known.since >= failures && (!turn || ready(known, turn)));
  }
  /** Jini queues one scan behind a running one, shares it between rechecks, and rejects with its error. */
  async function recheck(): Promise<Scan> { return (await cache.fresh({}))!; }
  async function whole(): Promise<Scan> {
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

/** What a running scan already knows, for a caller that does not want to wait for every CLI. */
function createEarlyAnswers() {
  let known: Marked | undefined;
  const listeners = new Set<(scan: Marked) => void>();
  return {
    publish(scan: Marked) {
      known = scan;
      for (const hear of listeners) hear(scan);
    },
    clear() { known = undefined; },
    /** The first early answer of a running scan that `counts`, otherwise the whole scan. */
    async orWhole(whole: () => Promise<Scan>, counts: (scan: Marked) => boolean): Promise<Scan> {
      let hear!: (scan: Marked) => void;
      const answer = new Promise<Scan>(resolve => { hear = scan => { if (counts(scan)) resolve(scan); }; });
      listeners.add(hear);
      if (known) hear(known);
      try { return await Promise.race([answer, whole()]); }
      finally { listeners.delete(hear); }
    },
  };
}

async function scan(base: NodeJS.ProcessEnv, driver: ExternalDriverEnvironment | undefined, { first, publish }: Lead) {
  const env = await loginEnvironment(base);
  const runtime = createNativeAgentRuntime({ env });
  try {
    // The driver has nothing to install or sign in to. It stays last, so a signed-in CLI is preferred.
    const offered: ProviderStatus[] = driver ? [{ id: externalDriver, installed: true, auth: 'signed-in' }] : [];
    const all = (rows: ProviderStatus[]) => ({ providers: [...rows, legacyGemini(env), ...offered], env });
    return all(await checkProviders(id => status({ id, runtime, env }), { first, publish: rows => publish(all(rows)) }));
  } finally { await runtime.dispose({}); }
}

/**
 * Checks the owner's selected CLI before the others and publishes it at once, the others marked `checking`. With no
 * CLI selected they are all checked together. The rows come back in the same order either way.
 */
export async function checkProviders(check: (id: NativeId) => Promise<ProviderStatus>,
  { first, publish }: { first?: Lead['first']; publish(rows: ProviderStatus[]): void }) {
  const lead = enabled.find(id => id === first);
  const head = lead ? await check(lead) : undefined;
  if (head) publish(enabled.map((id): ProviderStatus => id === lead ? head : { id, installed: false, auth: 'unknown', checking: true }));
  return Promise.all(enabled.map(id => head && id === lead ? head : check(id)));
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
