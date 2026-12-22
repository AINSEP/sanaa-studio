import { ProgramRefusal, runProgram as runJiniProgram } from '@jini-ai/platform/process';
import { Refusal } from '@sanaa/contracts';

/** One launch of a separately installed program. Sanaa chooses every argument; nothing is parsed by a shell. */
export type ProgramRequest = {
  /** Absolute path of the program. */
  command: string;
  args: readonly string[];
  signal: AbortSignal;
  /** Milliseconds before the program is stopped. */
  timeout: number;
  /** The program's name in incident logs. */
  label: string;
  /** The most stdout bytes accepted, whether streamed or buffered. */
  maxStdout: number;
  /** Owner-facing messages: `timeout` and `overflow` stop the program, `refused` explains a non-zero exit it chose. */
  messages: { timeout: string; overflow: string; refused: string };
  /** Whether a non-zero exit means the program refused its input, judged from its stderr tail. Defaults to every exit. */
  refuses?(stderr: string): boolean;
  /** Variables added to the minimal locale-only environment. */
  env?: Readonly<Record<string, string>>;
  /** Receives stdout text as it arrives; the resolved value is then empty. */
  output?(chunk: string): void;
  /** Working directory; Sanaa's own when absent. */
  cwd?: string;
  /**
   * Makes the launch interactive: stdin becomes a pipe handed to this callback once, right after the launch. Writes
   * after the program exits are dropped. Every other guarantee is unchanged, so `timeout` bounds the whole session.
   */
  input?(stdin: ProgramInput): void;
  /** Receives the program's process ID right after a successful launch; on POSIX it is also its process group ID. */
  started?(pid: number): void;
};

/** The write side of an interactive launch. */
export type ProgramInput = { write(text: string): void; end(): void };

export { ProgramFailure } from '@jini-ai/platform/process';

/** Run a program through Jini, preserving Sanaa's owner-facing refusal codes. */
export async function runProgram(request: ProgramRequest): Promise<string> {
  try {
    return await runJiniProgram(request);
  } catch (error) {
    if (error instanceof ProgramRefusal) {
      throw new Refusal(error.reason === 'timeout' ? 'unavailable' : 'invalid_input', error.message);
    }
    throw error;
  }
}
