// A generated input which the engine refused for want of something is run again with it prepared or filled in.
// An engine's input file lists its states as { when: /engine message/, steps: [[command, params], ...] }.
// `steps` may also be a function of (context, ordinary reply) whose result supplies identifiers.
import { play } from './inputs/common.mjs';
import { askedFor, generatedRecipe, replyIds } from './generated.mjs';
import { runCommand } from './direct.mjs';

/** The ordinary document with each state's steps applied in turn. Identifiers from the last step win. */
export function prepared(ordinary, ...states) {
  const makes = states.map(({ steps }) => typeof steps === 'function' ? steps : play(...steps));
  const ids = ordinary.ids ?? replyIds;
  return {
    ...ordinary,
    setup: async context => {
      const first = await ordinary.setup(context);
      const replies = [];
      for (const make of makes) replies.push(await make(context, first));
      const last = replies.pop();
      return replies.length ? { first, earlier: replies, last } : { first, last };
    },
    ids: ({ first, earlier = [], last }) => Object.assign({}, ids(first), ...earlier.map(replyIds), replyIds(last)),
  };
}

/** How many states one command may be given, where each refusal asks for something more. */
const deepest = 3;

/** How many optional fields a command may be given, one for each refusal which names another. */
const mostAsked = 2;
const pathField = /^(?:path|file|output|dir)$|Path$/u;

const sentBy = reply => reply.input?.arguments?.params ?? reply.input?.arguments?.args ?? {};

/** Adds the state, or else the optional field, which answers the latest refusal. False when nothing new does. */
function answer({ states, used, asked, signature, command }, reply) {
  const state = used.length < deepest && states.find(item => !used.includes(item) && item.when.test(reply.reason));
  if (state) return used.push(state) > 0;
  if (asked.length >= mostAsked) return false;
  const name = askedFor(signature, { command, reason: reply.reason, sent: sentBy(reply) });
  if (name === undefined || asked.includes(name)) return false;
  return asked.push(name) > 0;
}

const preparation = (used, asked) =>
  [...used.map(item => String(item.when)), ...asked.map(name => 'asked for ' + name)].join(' then ');

/** The first run, then a fresh attempt for each answer to the latest refusal. Every attempt stays in the log. */
export async function withState(context, command, { signature, ordinary, states = [] }) {
  const used = [];
  const asked = [];
  const run = () => {
    const document = used.length ? prepared(ordinary, ...used) : ordinary;
    return runCommand(context, command, generatedRecipe(command, signature, { ...document, asked }));
  };
  let reply = await run();
  const firstReason = reply.reason;
  const attempts = [...reply.attempts];
  while (reply.ran === 'refused' && answer({ states, used, asked, signature, command }, reply)) {
    const before = reply;
    reply = await run();
    attempts.push(...reply.attempts);
    // A refused file path says nothing about the command's other form of input, so it is not `unavailable`.
    if (reply.ran === 'unavailable' && pathField.test(asked.at(-1) ?? '')) reply = before;
  }
  if (!used.length && !asked.length) return reply;
  return { ...reply, attempts, prepared: preparation(used, asked), firstReason };
}
