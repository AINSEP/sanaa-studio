import type { WorkerTurn } from '@sanaa/contracts';

/** Jini advertises native image generation under web access. Studio files the result itself (`generated-media`), for the same turns. */
export function pictureGuidance(turn: WorkerTurn, capabilities?: readonly string[]) {
  if (turn.provider !== 'codex' || !turn.fullAccess?.web || !turn.fullAccess.fileWrite) return;
  if (!capabilities?.includes('imageGeneration')) return;
  return [
    'When asked to generate a picture, call your own built-in image generation tool (gpt-image-2) in this session.',
    'Do not start another codex process, or any script or command, to draw it.',
    'Never use an API key, another provider, a paid fallback or a new account. If the built-in is unavailable, explain that.',
    'Studio adds the finished picture to the Library and to this chat itself, once your reply ends. Do not copy or move it, and do not call asset.save_generated for it.',
    'Send no image bytes or URLs in chat. Do not say that the picture is already in the Library.',
  ].join(' ');
}
