// A generated input which the engine refused for want of something to work on is run once more with it prepared.
// An engine's input file lists its states as { when: /engine message/, steps: [[command, params], ...] }.
// `steps` may also be a function of (context, ordinary reply) whose result supplies identifiers.
import { play } from './inputs/common.mjs';
import { generatedRecipe, replyIds } from './generated.mjs';
import { runCommand } from './direct.mjs';

/** The ordinary document with one state's steps applied. Identifiers from the last step win. */
export function prepared(ordinary, { steps }) {
  const make = typeof steps === 'function' ? steps : play(...steps);
  const ids = ordinary.ids ?? replyIds;
  return {
    ...ordinary,
    setup: async context => {
      const first = await ordinary.setup(context);
      return { first, last: await make(context, first) };
    },
    ids: ({ first, last }) => ({ ...ids(first), ...replyIds(last) }),
  };
}

/** The first run, or a second one in a fresh attempt when a state answers the refusal. Both stay in the log. */
export async function withState(context, command, { signature, ordinary, states = [] }) {
  const run = document => runCommand(context, command, generatedRecipe(command, signature, document));
  const first = await run(ordinary);
  const state = first.ran === 'refused' && states.find(item => item.when.test(first.reason));
  if (!state) return first;
  const second = await run(prepared(ordinary, state));
  return { ...second, attempts: [...first.attempts, ...second.attempts], prepared: String(state.when), firstReason: first.reason };
}
