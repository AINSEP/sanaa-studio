import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readOptional, writeJson } from '../files.mjs';

/** The agent sees only turns and tool results. Studio transport credentials stay in the adapter. */
export async function drive({ driver, directory, turnNumber, signal }) {
  let step = 1;
  let previousToolResults;
  while (!signal.aborted) {
    const turn = await driver.nextTurn();
    if (turn === null) {
      await delay(200, undefined, { signal });
      continue;
    }
    signal.throwIfAborted();
    const stem = join(directory, 'turn-' + turnNumber + '-step-' + step++);
    await writeJson(stem + '.request.json', { turnId: turn.turnId, messages: turn.messages, tools: turn.tools, previousToolResults });
    const answer = await awaitReply(stem + '.reply.json', signal);
    await driver.reply(turn.turnId, answer);
    if ('text' in answer) return;
    previousToolResults = await driver.toolResults(turn.turnId);
  }
}

async function awaitReply(path, signal) {
  for (;;) {
    signal.throwIfAborted();
    const answer = await readOptional(path);
    if (answer !== undefined) return validateReply(answer);
    await delay(200, undefined, { signal });
  }
}

function toolCall(value) {
  return value && typeof value.name === 'string' && value.name.length > 0
    && value.input && typeof value.input === 'object' && !Array.isArray(value.input);
}

function validateReply(answer) {
  if (!answer || Object.keys(answer).length !== 1) throw new Error('A driver reply must contain text or toolCalls.');
  if (typeof answer.text === 'string' && answer.text.trim()) return { text: answer.text };
  if (Array.isArray(answer.toolCalls) && answer.toolCalls.length && answer.toolCalls.every(toolCall)) {
    return { toolCalls: answer.toolCalls.map(({ name, input }) => ({ name, input })) };
  }
  throw new Error('A driver reply requires nonempty text or tool calls with object inputs.');
}
