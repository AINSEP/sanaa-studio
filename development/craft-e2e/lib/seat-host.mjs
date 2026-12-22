import { copyFile, mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { readOptional, writeJson } from './files.mjs';

const program = fileURLToPath(new URL('../seat.mjs', import.meta.url));

/**
 * The runner's side of the seat: a temp folder holding `seat.mjs`, numbered `in-N.json` items for the model and its
 * `reply-N.json` answers. Nothing about the case goes there. Full requests and replies are kept in `archive`.
 */
export async function createSeat(archive) {
  const directory = await mkdtemp(join(tmpdir(), 'x-'));
  await copyFile(program, join(directory, 'seat.mjs'));
  await mkdir(archive);
  let count = 0;
  let over;
  const post = async item => {
    const number = ++count;
    await writeJson(join(directory, 'in-' + number + '.json'), item);
    return number;
  };
  return {
    directory,
    async exchange(item, { step, turn, number, signal }) {
      const stem = join(archive, 'turn-' + turn + '-step-' + number);
      await writeJson(stem + '.request.json', step);
      const reply = join(directory, 'reply-' + await post(item) + '.json');
      for (;;) {
        signal.throwIfAborted();
        const answer = await readOptional(reply);
        if (answer !== undefined) {
          await writeJson(stem + '.reply.json', answer);
          return answer;
        }
        await delay(100, undefined, { signal });
      }
    },
    ended: reason => post({ type: 'ended', reason }),
    over() {
      over ??= post({ type: 'over' });
      return over;
    },
  };
}
