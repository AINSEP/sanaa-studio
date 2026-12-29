import './fixtures/own-environment.js';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { createInMemoryEventLog, createRunLifecycle } from '@jini-ai/daemon';
import { CliFailure, Refusal, type WorkerTurn } from '@sanaa/contracts';
import { classifyFailure } from '../src/failure.js';
import { runNative } from '../src/native.js';
import { cliSignInMessage } from '../src/native-events.js';
import type { NativeExecutors } from '../src/native-executor.js';

const token = 'ab'.repeat(32);
const secret = 'plain-environment-secret';

type Lifecycle = ReturnType<typeof createRunLifecycle>;
type Cli = (lifecycle: Lifecycle, runId: string) => Promise<unknown>;

/** Runs one turn on Jini's real run lifecycle, with `cli` standing in for the launched process. */
async function failedTurn(t: TestContext, cli: Cli, { signal = new AbortController().signal, provider = 'claude', env = {}, startupError }: {
  signal?: AbortSignal; provider?: Extract<WorkerTurn['provider'], 'claude' | 'codex'>; env?: NodeJS.ProcessEnv; startupError?: Error;
} = {}) {
  const state = await mkdtemp(join(tmpdir(), 'sanaa-cli-failure-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  const lifecycle = createRunLifecycle({ eventLog: createInMemoryEventLog({}, { maxEntriesPerRun: 100 }) }, { slowRunThresholdMs: null });
  const service = {
    lifecycle, bind: (_run: unknown, work: () => Promise<unknown>) => work(), release: () => undefined,
    native: { getAgentDef: () => ({ id: 'claude', name: 'Claude', bin: 'claude' }) },
    agentRuntime: { launch: { planRun: () => ({ verdict: 'RUN', bridged: true }) }, models: { resolveForLaunch: async () => ({ model: 'sonnet' }) } },
    executor: { run: async ({ runId }: { runId: string }) => { await cli(lifecycle, runId); } },
  };
  return runNative({
    turn: { id: 'turn', provider, message: 'Hello', history: '', token, endpoint: 'http://127.0.0.1:1/mcp' },
    env: { SERVICE_KEY: secret, ...env }, state, signal, emit: () => undefined, spawned: () => undefined, commandGuidance: '',
    executors: { get: async () => { if (startupError) throw startupError; return service; } } as unknown as NativeExecutors,
  }).then(() => assert.fail('The turn succeeded'), (error: unknown) => error);
}

const exitsWith = (stderr: string): Cli => async (lifecycle, runId) => {
  await lifecycle.emit({ runId, input: { event: 'stderr', data: { chunk: stderr } } });
  await lifecycle.finish({ runId, status: 'failed', code: 1, signal: null, resumable: false });
};

test('a non-zero exit keeps a plain sentence and records the redacted CLI text', async t => {
  const stderr = 'loading /home/sample/private/config.json\nbridge token ' + token + '\nkey ' + secret + '\nsocket hang up\n';
  const error = await failedTurn(t, exitsWith(stderr));
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI exited with code 1.');
  assert.match(error.detail, /^exit 1 \| /);
  assert.match(error.detail, /socket hang up/);
  assert.doesNotMatch(error.detail, /private\/config|plain-environment-secret|abababab/);
  assert.ok(error.detail.length <= 500);
  assert.equal(classifyFailure(error).detail, error.detail);
  assert.equal(classifyFailure(error).message, error.message);
});

test('long CLI output keeps its newest lines', async t => {
  const error = await failedTurn(t, exitsWith('earlier line of output\n'.repeat(200) + 'the last line says why\n'));
  assert.ok(error instanceof CliFailure);
  assert.match(error.detail, /the last line says why$/);
  assert.ok(error.detail.length <= 500);
});

test('a launch failure records what the launcher said', async t => {
  const error = await failedTurn(t, async () => { throw new Error('spawn failed: resource busy, token ' + token); });
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'Studio could not start the CLI with its MCP tools.');
  assert.match(error.detail, /spawn failed: resource busy/);
  assert.doesNotMatch(error.detail, /abababab/);
});

test('an executor setup failure identifies the failed step and keeps diagnostics private', async t => {
  const error = await failedTurn(t, async () => assert.fail('The CLI should not start'), {
    startupError: new Error('runtime initialization failed: ' + token + ' ' + secret),
  });
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'Studio could not initialize the assistant runtime.');
  assert.match(error.detail, /runtime initialization failed/);
  assert.ok(!error.detail.includes(token) && !error.detail.includes(secret));
});

test('a sign-in refusal carries no detail', async t => {
  const error = await failedTurn(t, async () => { throw Object.assign(new Error('not signed in'), { code: 'AUTH_REQUIRED' }); });
  assert.ok(error instanceof Refusal && !(error instanceof CliFailure));
  assert.equal(error.message, cliSignInMessage);
  assert.equal(classifyFailure(error).detail, undefined);
});

test('a cancelled turn records nothing', async t => {
  const stop = new AbortController();
  const error = await failedTurn(t, async (lifecycle, runId) => {
    await lifecycle.emit({ runId, input: { event: 'stderr', data: { chunk: 'stopping\n' } } });
    stop.abort();
    await lifecycle.finish({ runId, status: 'cancelled', code: null, signal: 'SIGTERM', resumable: false }).catch(() => undefined);
  }, { signal: stop.signal });
  assert.ok(!(error instanceof CliFailure));
});

test('Claude usage limits show the reset time and leave CLI diagnostics in the record', async t => {
  const error = await failedTurn(t, exitsWith("You've hit your limit · resets 2pm (America/New_York)\nDebug: " + secret));
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI reached its usage limit. Resets at 2pm (America/New_York).');
  assert.equal(classifyFailure(error).message, error.message);
  assert.doesNotMatch(error.detail, new RegExp(secret));
});

test('Codex usage limits in structured errors preserve the reset time', async t => {
  const error = await failedTurn(t, async (lifecycle, runId) => {
    const message = "You've hit your usage limit. Please try again at Dec 23rd, 2026 3:12 PM.";
    await lifecycle.emit({ runId, input: { event: 'error', data: { message, error: { code: 'RATE_LIMITED', message } } } });
    await lifecycle.finish({ runId, status: 'failed', code: 1, signal: null, resumable: false });
  }, { provider: 'codex' });
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI reached its usage limit. Resets at Dec 23rd, 2026 3:12 PM.');
});

test('ordinary settings never blank the reset time', async t => {
  // A shell level, a flag and a time zone are not secrets, although each is also part of a reset time.
  const env = { SHLVL: '3', SOME_FLAG: '1', TZ: 'America/New_York' };
  for (const reset of ['1:00 PM', '3:12 PM', '2pm (America/New_York)']) {
    const error = await failedTurn(t, exitsWith("You've hit your usage limit. Resets at " + reset + '.'), { env });
    assert.ok(error instanceof CliFailure);
    assert.equal(error.message, 'The CLI reached its usage limit. Resets at ' + reset + '.');
  }
});

test('a credential shaped like a reset time is still withheld from the notice', async t => {
  const error = await failedTurn(t, exitsWith("You've hit your usage limit. Resets at 2026-12-23T15:12:00Z."),
    { env: { SERVICE_TOKEN: '2026-12-23T15:12:00Z' } });
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI reached its usage limit. Resets at [REDACTED:exact_secret].');
});

test('running out of credits shows the usage limit without a reset time', async t => {
  const error = await failedTurn(t, exitsWith('The account is out of credits.'));
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI reached its usage limit.');
});

test('the last reported CLI cause decides between a usage limit and sign-in', async t => {
  const rate = { message: 'Rate limit', code: 'RATE_LIMITED' };
  const signIn = { message: 'Please sign in.', code: 'AUTH_REQUIRED' };
  for (const reports of [[rate, signIn], [signIn, rate]]) {
    const error = await failedTurn(t, async (lifecycle, runId) => {
      for (const report of reports) {
        await lifecycle.emit({ runId, input: { event: 'error', data: { message: report.message, error: report } } });
      }
      await lifecycle.finish({ runId, status: 'failed', code: 1, signal: null, resumable: false });
    });
    assert.ok(error instanceof Refusal);
    assert.equal(error.message, reports.at(-1) === signIn ? cliSignInMessage : 'The CLI reached its usage limit.');
  }
});

test('a final sign-in failure on stderr takes precedence over an earlier rate limit', async t => {
  const error = await failedTurn(t, async (lifecycle, runId) => {
    const message = 'Rate limit';
    await lifecycle.emit({ runId, input: { event: 'error', data: { message, error: { message, code: 'RATE_LIMITED' } } } });
    await exitsWith('Please sign in.')(lifecycle, runId);
  });
  assert.ok(error instanceof Refusal);
  assert.equal(error.message, cliSignInMessage);
});

test('only account limits get the usage-limit message', async t => {
  for (const [report, expected] of [
    ['Disk quota exceeded', 'The CLI exited with code 1.'],
    ['Context limit reached', 'The CLI exited with code 1.'],
    ['usage_limit_reached', 'The CLI reached its usage limit.'],
    ['You have exhausted your weekly allowance.', 'The CLI reached its usage limit.'],
  ] as const) {
    const error = await failedTurn(t, exitsWith(report));
    assert.ok(error instanceof CliFailure);
    assert.equal(error.message, expected, report);
  }
});

test('a structured provider cause can be more specific than the driver message', async t => {
  const error = await failedTurn(t, async (lifecycle, runId) => {
    await lifecycle.emit({ runId, input: { event: 'error', data: {
      message: 'The run failed.',
      error: { code: 'AGENT_EXECUTION_FAILED', message: 'You have exhausted your weekly allowance.' },
    } } });
    await lifecycle.finish({ runId, status: 'failed', code: 1, signal: null, resumable: false });
  });
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI reached its usage limit.');
});

test('the last cause owns the reset time on a following line', async t => {
  const error = await failedTurn(t, exitsWith("Please sign in.\nYou've hit your usage limit.\nResets at 2pm.\nDebug: " + secret));
  assert.ok(error instanceof CliFailure);
  assert.equal(error.message, 'The CLI reached its usage limit. Resets at 2pm.');
});
