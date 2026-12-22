import { writeFileSync } from 'node:fs';

// Never answers a cancel, a disconnect or SIGTERM: only a hard kill ends it.
process.on('SIGTERM', () => {});
process.on('message', raw => {
  if (raw.type !== 'run') return;
  writeFileSync('wedged-pid', String(process.pid));
  setInterval(() => {}, 1000);
});
