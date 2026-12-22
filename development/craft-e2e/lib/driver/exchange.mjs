import { setTimeout as delay } from 'node:timers/promises';

// Studio wraps a turn in earlier history when the CLI has no session of its own. The seat keeps its own memory.
const historyEnd = '\n\nCurrent user message:\n';
const textOf = content => typeof content === 'string' ? content : JSON.stringify(content);

/** The model sees only turns and tool results. Studio transport credentials stay in the adapter. */
export async function drive({ driver, seat, record, signal }) {
  let step = await firstStep(driver, signal);
  let item = turnItem(step, record.number);
  for (let number = 1; ; number++) {
    const answer = validateReply(await seat.exchange(item, { step, turn: record.number, number, signal }));
    signal.throwIfAborted();
    if ('text' in answer) {
      record.reply = answer.text;
      await driver.reply(step.turnId, answer);
      return;
    }
    const [{ name, input }] = answer.toolCalls;
    const call = { name, input };
    record.calls.push(call);
    await driver.reply(step.turnId, answer);
    step = await driver.toolResults(step.turnId);
    Object.assign(call, resultOf(step.results));
    item = { type: 'results', results: step.results };
  }
}

async function firstStep(driver, signal) {
  for (;;) {
    signal.throwIfAborted();
    const step = await driver.nextTurn();
    if (step) return step;
    await delay(200, undefined, { signal });
  }
}

function turnItem({ messages, tools }, turn) {
  const prompt = textOf(messages.findLast(message => message.role === 'user').content);
  const at = prompt.lastIndexOf(historyEnd);
  const user = at < 0 ? prompt : prompt.slice(at + historyEnd.length);
  if (turn > 1) return { type: 'turn', user };
  const system = messages.filter(message => message.role === 'system').map(message => textOf(message.content)).join('\n\n');
  return { type: 'turn', system, user, tools };
}

function resultOf([result]) {
  return { result: result.content, isError: result.content?.isError === true };
}

function toolCall(value) {
  return value && typeof value.name === 'string' && value.name.length > 0
    && value.input && typeof value.input === 'object' && !Array.isArray(value.input);
}

function validateReply(answer) {
  if (!answer || Object.keys(answer).length !== 1) throw new Error('A driver reply must contain text or toolCalls.');
  if (typeof answer.text === 'string' && answer.text.trim()) return { text: answer.text };
  if (Array.isArray(answer.toolCalls) && answer.toolCalls.length === 1 && answer.toolCalls.every(toolCall)) {
    return { toolCalls: answer.toolCalls.map(({ name, input }) => ({ name, input })) };
  }
  throw new Error('A driver reply requires nonempty text or one tool call with an object input.');
}
