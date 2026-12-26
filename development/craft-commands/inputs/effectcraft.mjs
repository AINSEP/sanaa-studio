import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, mp4, output, play, project } from './common.mjs';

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

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: withFootage };

const top = { layer: '#1' };
const chosen = ['layer.select', { layers: ['#1'] }];
const keyAt = (time, value) => ['prop.addKey', { ...top, path: 'transform/opacity', time, value }];
const applied = effect => [chosen, ['effect.apply', { effect }]];

/** What a refused generated command is given to work on. */
export const states = [
  { when: /select keyframes first/u, steps: [keyAt(0, 40), keyAt(0.5, 100), ['keys.selectAll', { layers: ['#1'] }]] },
  { when: /have no masks|no such mask/u,
    steps: [['mask.new', { ...top, vertices: [[4, 4], [40, 4], [40, 40], [4, 40]], closed: true }], chosen] },
  // Without an output path the engine would render into the home folder, and refuses.
  { when: /render queue is empty/u, steps: async context => { await call(context, 'renderQueue.add', render(context)); } },
  { when: /no current track/u, steps: [chosen, ['track.motion', top]] },
  { when: /select a text layer|edit text or select/u, steps: [['layer.newText', { text: 'Sample' }], chosen] },
  { when: /not a shape layer/u, steps: [['layer.newShape', { kind: 'rect' }]] },
  { when: /no 3D Camera Tracker/u, steps: applied('3D Camera Tracker') },
  { when: /no such effect/u, steps: applied('Gaussian Blur') },
  { when: /add properties to Essential Graphics/u, steps: [['essential.addProperty', { ...top, path: 'transform/opacity' }]] },
  { when: /open footage in the Footage panel/u, steps: async context => {
    const { items } = await call(context, 'file.import', { paths: [context.session.paths.input['pattern.mp4']] });
    await call(context, 'footage.open', { item: items[0] });
  } },
];
