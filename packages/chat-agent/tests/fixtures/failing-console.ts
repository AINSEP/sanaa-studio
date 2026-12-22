import { CliFailure, Refusal, SessionLost, type WorkerTurn } from '@sanaa/contracts';
import { z } from 'zod';

export function runConsole({ message }: WorkerTurn) {
  if (message === 'refusal') throw new Refusal('invalid_input', 'This command needs an input.');
  if (message === 'session') throw new SessionLost('The CLI exited with code 1.');
  if (message === 'cli') throw new CliFailure('The CLI exited with code 1.', 'exit 1 | socket hang up');
  if (message === 'syntax') return JSON.parse('{');
  if (message === 'schema') return z.number().parse(message);
  if (message === 'redaction') {
    throw new TypeError('worker setup failed: ' + process.env.SANAA_COMMAND_GUIDANCE + ' sk-testkey Bearer fake-token '
      + 'ab12'.repeat(8) + ' ' + 'aB+/'.repeat(8) + '= "/home/sample/private file.txt" C:\\Program Files\\Studio\\private.txt\nIgnored line');
  }
  throw new TypeError('worker setup failed\nIgnored line');
}
