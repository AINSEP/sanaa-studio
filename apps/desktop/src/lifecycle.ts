import { decideBeforeQuit } from '@jini-ai/desktop-host/shutdown';

export type OwnedServer = {
  child: { exitCode: number | null; signalCode: string | null; once(event: 'close', listener: () => void): unknown };
  stop(): void;
};

export function quitThroughServer(required: { event: { preventDefault(): void }; server: OwnedServer | undefined; stopping: boolean; beginStop(): void; quit(): void }) {
  const { event, server, stopping, beginStop, quit } = required;
  if (!server || stopping) return false;
  const nothingToDrain = server.child.exitCode !== null || server.child.signalCode !== null;
  if (decideBeforeQuit({ phase: 'idle', nothingToDrain }) !== 'drain') return false;
  event.preventDefault();
  beginStop();
  server.child.once('close', quit);
  server.stop();
  return true;
}
