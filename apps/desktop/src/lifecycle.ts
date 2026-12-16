export type OwnedServer = {
  child: { exitCode: number | null; signalCode: string | null; once(event: 'close', listener: () => void): unknown };
  stop(): void;
};

function exited(child: OwnedServer['child']) {
  return child.exitCode !== null || child.signalCode !== null;
}

export function quitThroughServer(required: { event: { preventDefault(): void }; server: OwnedServer | undefined; stopping: boolean; beginStop(): void; quit(): void }) {
  const { event, server, stopping, beginStop, quit } = required;
  if (stopping || !server || exited(server.child)) return;
  event.preventDefault();
  beginStop();
  server.child.once('close', quit);
  server.stop();
}
