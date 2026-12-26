import { parseArgs } from 'node:util';

export function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      engine: { type: 'string' }, commands: { type: 'string' }, log: { type: 'string' }, dir: { type: 'string' },
      sample: { type: 'string' }, seed: { type: 'string' }, baseline: { type: 'string' },
      'direct-only': { type: 'boolean' }, commit: { type: 'string' }, run: { type: 'string' },
    },
  });
  const [mode = 'run'] = positionals;
  if (positionals.length > 1 || !['run', 'join', 'replay', 'inputs'].includes(mode)) throw new Error('Use run, join, replay or inputs.');
  if (values.commands && !values.engine) throw new Error('--commands needs --engine.');
  if ((values.sample || mode === 'replay') && !values.seed) throw new Error('Sampling needs --seed.');
  if (mode === 'run' && !values.log && !values.dir) throw new Error('Use --log or --dir to store evidence.');
  if (values.log && !values.engine) throw new Error('--log needs --engine.');
  if (['join', 'replay'].includes(mode) && !values.dir) throw new Error('Use --dir for the logs.');
  if (mode === 'replay' && !values.baseline) throw new Error('Replay needs --baseline.');
  return { ...values, mode };
}
