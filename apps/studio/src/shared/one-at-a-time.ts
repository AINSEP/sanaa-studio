/** Wraps a poll so a tick is skipped while the last one is still running, and a slow server is never stacked with requests. */
export function oneAtATime(run: () => Promise<unknown>): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try { await run(); }
    finally { running = false; }
  };
}
