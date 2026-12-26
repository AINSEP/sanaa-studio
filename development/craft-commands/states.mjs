// A generated input which the engine refused for want of something to work on is run once more with it prepared.
// An engine's input file lists its states as { when: /engine message/, steps: [[command, params], ...] }.
// `steps` may also be a function of (context, ordinary reply) whose result supplies identifiers.
import { play } from './inputs/common.mjs';
import { generatedRecipe, replyIds } from './generated.mjs';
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

/** The first run, then a fresh attempt for each state that answers the latest refusal. Every attempt stays in the log. */
export async function withState(context, command, { signature, ordinary, states = [] }) {
  const run = document => runCommand(context, command, generatedRecipe(command, signature, document));
  let reply = await run(ordinary);
  const firstReason = reply.reason;
  const attempts = [...reply.attempts];
  const used = [];
  while (reply.ran === 'refused' && used.length < deepest) {
    const state = states.find(item => !used.includes(item) && item.when.test(reply.reason));
    if (!state) break;
    used.push(state);
    reply = await run(prepared(ordinary, ...used));
    attempts.push(...reply.attempts);
  }
  if (!used.length) return reply;
  return { ...reply, attempts, prepared: used.map(item => String(item.when)).join(' then '), firstReason };
}
