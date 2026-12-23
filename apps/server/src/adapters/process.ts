import { ProgramRefusal, runProgram as runJiniProgram, type ProgramRequest } from '@jini-ai/platform/process';
import { Refusal } from '@sanaa/contracts';

export { ProgramFailure, type ProgramInput, type ProgramRequest } from '@jini-ai/platform/process';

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
