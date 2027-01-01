import { mkdir, realpath, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { createAgentRuntimeBindings } from '@jini-ai/agent-runtime';

type Bindings = ReturnType<typeof createAgentRuntimeBindings>;
export const pictureStore = (state: string) => join(state, 'codex-state', 'generated_images');

/** A staged home may already link the CLI's picture folder. When absent, keep new pictures
 * in Studio's state so retiring the process cannot discard them before Library intake. */
async function linkPictures(home: string, state: string) {
  const folder = pictureStore(state);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  if (await realpath(folder) !== folder) return;
  await symlink(folder, join(home, 'generated_images'), 'junction');
}

export function withPictureStore(bindings: Bindings, state: string): Bindings {
  return { ...bindings, strategies: { for(required) {
    const slots = bindings.strategies.for(required);
    const home = slots.mcpHome;
    if (required.def.id !== 'codex' || !home) return slots;
    const stage: typeof home.stage = async (...args) => {
      const result = await home.stage(...args);
      if (result.kind === 'staged') await linkPictures(result.home.path, state).catch(() => undefined);
      return result;
    };
    return { ...slots, mcpHome: { ...home, stage, stageWithoutBridge: stage } };
  } } };
}
