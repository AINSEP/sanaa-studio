import { writeFileSync } from 'node:fs';

process.on('message', ({ turn }) => process.send({ type: 'failed', id: turn.id, message: 'Slow worker replied.' }));
process.once('disconnect', () => setTimeout(() => { writeFileSync('worker-finished', ''); process.exit(0); }, 300));
