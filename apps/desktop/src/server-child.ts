import { spawn } from 'node:child_process';
import { z } from 'zod';

const local = z.string().regex(/^http:\/\/127\.0\.0\.1:\d+$/);
const handoff = z.strictObject({ type: z.literal('sanaa.ready'), address: local, cookie: z.string().regex(/^sanaa_owner=[0-9a-f]{64}$/) });

export function spawnServer(required: { exec: string; entry: string; studio: string; agent: string; data: string; path: string }) {
  const child = spawn(required.exec, ['--optimize-for-size', required.entry], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true,
    env: { ELECTRON_RUN_AS_NODE: '1', PATH: required.path, SANAA_DATA_DIR: required.data,
      SANAA_STUDIO_DIR: required.studio, SANAA_AGENT_ENTRY: required.agent, SANAA_DESKTOP_PID: String(process.pid), ...traceEnvironment(),
      OPENCODE_BIN: process.env.OPENCODE_BIN,
      SANAA_EFFECTCRAFT_PATH: process.env.SANAA_EFFECTCRAFT_PATH,
      SANAA_DECKCRAFT_PATH: process.env.SANAA_DECKCRAFT_PATH,
    },
  });
  const ready = new Promise<z.output<typeof handoff>>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('The server did not report readiness.')), 15_000);
    child.on('message', function boot(message) {
      const found = handoff.safeParse(message);
      if (!found.success) return;
      clearTimeout(timeout);
      child.off('message', boot);
      resolve(found.data);
    });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error('The Studio server exited before becoming ready.'));
    });
  });
  const stop = () => {
    if (child.connected) child.disconnect();
    else child.kill('SIGTERM');
    const timeout = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }, 7000);
    child.once('close', () => clearTimeout(timeout));
  };
  return { ready, child, stop };
}

function traceEnvironment() {
  const { SANAA_TRACE_PATH, SANAA_TRACE_SCENARIO, SANAA_TRACE_COMMIT } = process.env;
  return SANAA_TRACE_PATH ? { SANAA_TRACE_PATH, SANAA_TRACE_SCENARIO, SANAA_TRACE_COMMIT } : {};
}
