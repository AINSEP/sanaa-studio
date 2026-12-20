import { join } from 'node:path';
import { confine as confineProgram, SandboxUnavailable, type Sandbox as ProgramSandbox } from '@jini-ai/platform/sandbox';
import { Refusal, type CraftSandboxPolicy } from '@sanaa/contracts';
import { runProgram, type ProgramRequest } from '../process.js';
import { guardLimits, platformMemoryWatch, type GuardLimits, type MemoryWatch } from './guards.js';
import { platformSandbox, type Launch, type Sandbox, type SandboxScope } from './sandbox.js';

/** What confines every engine launch: the OS sandbox, the memory watch and the job's budgets. */
export type Confinement = { sandbox: Sandbox; memory: MemoryWatch; limits: GuardLimits; messages?: BudgetMessages };

/** One launch's runner options, without the program and arguments the sandbox wraps. */
export type ConfinedOptions = Omit<ProgramRequest, 'command' | 'args'>;

type BudgetMessages = { memory: string; disk: string };

type ConfinementOptions = {
  root: string; platform?: NodeJS.Platform; label: string; sandbox?: CraftSandboxPolicy;
  install?: string; override?: string; overrides?: Partial<Confinement>;
};

export function createConfinement(input: ConfinementOptions): Confinement {
  return {
    sandbox: platformSandbox({ hidden: [input.root], platform: input.platform, label: input.label, policy: input.sandbox, work: join(input.root, 'work'),
      install: input.override === undefined ? input.install : undefined, programFileOnly: input.sandbox === 'staging-only' && input.override !== undefined }),
    memory: platformMemoryWatch(), limits: guardLimits(), ...input.overrides,
  };
}

function budgetMessage(kind: keyof BudgetMessages, label: string) {
  return label + ' exceeded the ' + (kind === 'disk' ? 'disk space' : 'memory') + ' Sanaa allows for one job.';
}

/** Prepare the sandbox before the caller starts the program and receives its stdin writer. */
export async function confine(
  { label, ...launch }: Launch & { label: string },
  scope: SandboxScope,
  confinement: Confinement,
): Promise<(options: ConfinedOptions) => Promise<string>> {
  const run = await confineProgram(launch, scope, {
    ...confinement,
    sandbox: programSandbox(confinement.sandbox),
    messages: confinement.messages ?? { memory: budgetMessage('memory', label), disk: budgetMessage('disk', label) },
    runner: runProgram,
    hardKillOnBreach: true,
  });

  return async options => {
    try {
      return await run(options);
    } catch (error) {
      if (error instanceof SandboxUnavailable) {
        throw error.cause ?? new Refusal('unavailable', error.message);
      }
      throw error;
    }
  };
}

function programSandbox(sandbox: Sandbox): ProgramSandbox {
  return {
    wrap: (launch, scope) => sandbox.wrap(launch, scope),
    refusal(error) {
      const refusal = sandbox.refusal(error);
      return refusal && Object.assign(new SandboxUnavailable(refusal.message), { cause: refusal });
    },
  };
}

/** `confine` and run in one call, for launches that need nothing between the two. */
export async function runConfined(request: ProgramRequest, scope: SandboxScope, confinement: Confinement) {
  const { command, args, ...options } = request;
  return (await confine({ command, args, label: options.label }, scope, confinement))(options);
}
