import { readFile } from 'node:fs/promises';
import { reading } from '../attempt.mjs';
import { digest } from '../catalog.mjs';
import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, mp4, output, play, project } from './common.mjs';
import { reviewed } from './effectcraft-reviewed.mjs';
import { statesFor } from './effectcraft-states.mjs';

export const media = ['pattern.mp4'];
export const skips = { 'app.quit': 'Would close the engine process.' };
const comp = { name: 'Audit Comp', width: 64, height: 64, frameRate: 24, duration: 1 };
const setup = play(['comp.new', comp]);
const withFootage = async context => {
  const result = await call(context, 'file.import', { paths: [context.session.paths.input['pattern.mp4']], newComp: true });
  if (!result.items?.length || result.errors?.length) throw new Error('The generated footage did not import.');
};
const inspect = inspectCommand('comp.info');
const render = context => ({ output: output(context.session, 'audit.mp4'), format: 'h264' });
const queued = async context => {
  await withFootage(context);
  return call(context, 'renderQueue.add', render(context));
};
const save = context => ({ path: output(context.session, 'audit.ecproj') });
const saved = { setup, params: save, files: file('audit.ecproj', project) };
const onComp = params => ({ setup, params });
const onFootage = params => ({ setup: withFootage, params });

export function controls(path) {
  return {
    wrongType: { ...wrongType('comp.settings', { width: 80 }), setup },
    outside: outsideFile({ command: 'file.saveAs', setup, args: save }, path + '.ecproj'),
  };
}

const reads = inputs('app.capabilities app.gpuInfo comp.info effect.list essential.list edit.history.list file.scripts.list file.timelineFormats jobs.list renderQueue.list');
export const commands = {
  ...reviewed,
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  'comp.new': { params: comp },
  'comp.open': onComp({ comp: comp.name }),
  'comp.settings': { ...onComp({ name: 'Revised Comp', width: 80, height: 72 }), inspection: inspect, compare: context => contains(context, 'Revised Comp') },
  'file.save': saved, 'file.saveAs': saved, 'file.saveCopy': saved,
  'file.import': { params: ({ session }) => ({ paths: [session.paths.input['pattern.mp4']], newComp: true }) },
  'file.importPlaceholder': onComp({ name: 'Missing Footage', width: 64, height: 64, frameRate: 24, duration: 1 }),
  'file.importSolid': onComp({ name: 'Blue Plate', color: '#2d65a0', width: 64, height: 64 }),
  'footage.info': onFootage({}),
  'layer.rename': onFootage({ name: 'Audit Footage' }),
  'layer.addMask': onFootage({ shape: 'ellipse', rect: [8, 8, 32, 32] }),
  'layer.addMarker': onFootage({ time: 0.25, comment: 'Test marker' }),
  'layer.transform': onFootage({ op: 'offsetPosition', delta: [5, 4, 0] }),
  'edit.selectAll': onFootage({}), 'edit.deselectAll': onFootage({}), 'edit.duplicate': onFootage({}),
  // The split is made at the current time, which starts on the layer's first frame.
  'edit.splitLayer': { setup: async context => { await withFootage(context); await call(context, 'time.set', { time: 0.5 }); } },
  'renderQueue.add': { setup: withFootage, params: render },
  'renderQueue.render': { setup: queued, params: { wait: true }, files: file('audit.mp4', mp4) },
};
export const studio = {
  namespace: 'effect', source: 'pattern.mp4', options: { format: 'h264' },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.mp4',
  open: async (context, path) => { await call(context, 'file.import', { paths: [path], newComp: true }); },
  cases: {
    'renderQueue.render': { tool: 'effect.export', input: { format: 'h264' } },
    ...Object.fromEntries([
      'comp.info', 'comp.settings', 'effect.list', 'essential.list', 'file.importPlaceholder', 'file.importSolid', 'layer.rename',
      'layer.addMask', 'layer.addMarker', 'layer.transform', 'edit.selectAll', 'edit.deselectAll', 'edit.duplicate',
      'edit.splitLayer', 'renderQueue.list', 'jobs.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;

/** `comp.info` leaves out keyframes, masks, effects, markers and the render queue; a saved copy holds them all. */
export async function snapshot(context) {
  const path = output(context.session, 'audit-snapshot.ecproj');
  await reading(context, 'file.saveCopy', { path });
  return digest(await readFile(path));
}

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: withFootage };

/** What a refused generated command is given to work on. */
export const states = statesFor({
  render, project: context => output(context.session, 'audit.ecproj'),
});
