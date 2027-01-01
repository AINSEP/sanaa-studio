import type { WorkerTurn } from '@sanaa/contracts';

/** Jini advertises native image generation under web access. Filing a local result also needs file writes. */
export function pictureGuidance(turn: WorkerTurn, capabilities?: readonly string[]) {
  if (turn.provider !== 'codex' || !turn.fullAccess?.web || !turn.fullAccess.fileWrite) return;
  if (!capabilities?.includes('imageGeneration')) return;
  return [
    'When asked to generate a picture, call your own built-in image generation tool (gpt-image-2) in this session.',
    'Do not start another codex process, or any script or command, to draw it.',
    'Never use an API key, another provider, a paid fallback or a new account. If the built-in is unavailable, explain that.',
    'Place the completed image in a new file inside this chat folder and call asset.save_generated with its relative path in path.',
    'Send no image bytes or URLs in chat. Report a Library save only after the tool confirms it.',
  ].join(' ');
}
