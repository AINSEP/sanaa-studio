import { basename } from 'node:path';
import { mustCall } from '../attempt.mjs';
import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, play, png, project } from './common.mjs';

const settings = { mesh: 'plane', resolution: 128, name: 'Sample Plane' };
const setup = play(['project.new', settings]);
const fill = { name: 'Sample Fill', color: '#3467a0', roughness: 0.35, metallic: 0.1 };
const withFill = play(['project.new', settings], ['layer.add.fill', fill]);
export const media = ['pattern.png'];
const save = { path: 'sample.tcraft' };
const saved = { setup: withFill, params: save, files: file(save.path, project) };
const inspect = inspectCommand('project.inspect');
const onProject = (params = {}) => ({ setup, params });
const onFill = (params = {}) => ({ setup: withFill, params });
const cameraSetup = play(['project.new', settings], ['camera.add', { name: 'Sample Camera' }]);
// The engine's file commands are disabled for automation; setups use its own file tools.
const asset = async context => {
  await setup(context);
  await mustCall(context, 'resource_import', { path: 'pattern.png' });
};

export function controls(path) {
  return {
    wrongType: { ...wrongType('project.rename', { name: 'Audit Plane' }), setup },
    // The file commands are disabled for automation, so the folder limit is tried on the engine's own file tool.
    outside: outsideFile({ command: 'project_save', tool: true, setup, args: () => save }, path + '.tcraft'),
  };
}

const reads = inputs(`
  alpha.list camera.get camera.list filter.list material.list project.autosaves project.inspect project.templates
  resource.list swatch.list layer.list
`);
const views = inputs(`
  camera.orthographic camera.perspective camera.rotation.free camera.rotation.constrained
  camera.snapRotate.down camera.snapRotate.up camera.snapRotate.left camera.snapRotate.right
  camera.view.back camera.view.bottom camera.view.front camera.view.left camera.view.right camera.view.top
`);
const withProject = entries => Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, { ...entry, setup }]));

const after = (...steps) => ({ setup: play(['project.new', settings], ['layer.add.fill', fill], ...steps), params: {} });
/** Commands that need one kind of effect selected, which the refusal alone does not say. */
const effects = {
  'effect.blending.bothToEveryChannel': after(['effect.add.paint', { target: 'content' }]),
  'effect.blending.paste': after(['effect.add.paint', { target: 'content' }], ['effect.blending.copy', {}]),
  'effect.filter.restoreDefaults': after(['effect.add.filter', {}]),
};

export const commands = {
  ...effects,
  ...withProject({ ...reads, ...views }),
  'project.new': { params: settings },
  'project.rename': { ...onProject({ name: 'Renamed Plane' }), inspection: inspect, compare: context => contains(context, 'Renamed Plane') },
  'project.sample': {},
  'file.save': saved,
  'file.saveAs': saved,
  'file.saveCopy': saved,
  'file.close': onProject(),
  'camera.add': onProject({ name: 'Sample Camera' }),
  'camera.orbit': onProject({ dx: 13, dy: -7 }),
  'camera.set': onProject({ yaw: 20, pitch: 15, fov: 35 }),
  'camera.view': onProject({ view: 'top' }),
  'camera.rotation': onProject({ mode: 'free' }),
  'camera.snapRotate': onProject({ yaw: 90, pitch: 0 }),
  'camera.next': { setup: cameraSetup },
  'camera.previous': { setup: cameraSetup },
  'camera.remove': { setup: cameraSetup, params: { name: 'Sample Camera' } },
  'camera.rename': { setup: cameraSetup, params: { name: 'Sample Camera', to: 'Overhead' } },
  'camera.select': { setup: cameraSetup, params: { name: 'Sample Camera' } },
  'layer.add.fill': { ...onProject(fill), inspection: inspect, compare: context => contains(context, fill.name) },
  'layer.add.group': onProject({ name: 'Samples' }),
  'layer.add.paint': onProject({ name: 'Detail' }),
  'layer.copy': onFill(),
  'layer.cut': onFill(),
  'layer.duplicate': onFill(),
  'layer.remove': onFill(),
  'layer.rename': { ...onFill({ name: 'Final Fill' }), inspection: inspect, compare: context => contains(context, 'Final Fill') },
  'layer.paste': { setup: async context => { await withFill(context); await call(context, 'layer.copy'); } },
  'resource.import': onProject({ path: 'pattern.png' }),
  'resource.export': { setup: asset, params: { name: 'pattern.png', path: 'resource.png' }, files: file('resource.png', png) },
  'resource.relink': { setup: asset, params: { name: 'pattern.png', path: 'pattern.png' } },
  'layer.add.image': { setup: asset, params: { name: 'pattern.png', projection: 'uv', channel: 'baseColor', scale: 1 } },
  'layer.add.decal': { setup: asset, params: { image: 'pattern.png', channel: 'baseColor' } },
};

export const studio = {
  namespace: 'texture', source: { tool: 'texture.generate', input: settings },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.tcraft',
  open: async (context, path) => { await mustCall(context, 'project_open', { path: basename(path) }); },
  cases: Object.fromEntries([
    'project.inspect', 'project.rename', 'camera.add', 'camera.orbit', 'camera.set', 'camera.view', 'camera.rotation',
    'camera.snapRotate', 'camera.get', 'layer.add.fill', 'layer.add.group', 'layer.add.paint', 'alpha.list',
    'filter.list', 'material.list', 'project.templates', 'resource.list',
  ].map(id => [id, commands[id]])),
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: withFill, relativePaths: true };

/** What a refused generated command is given to work on. */
/** A preset of the user's own, copied from a built-in one so its maps are ones the engine accepts. */
const ownPreset = async context => {
  const builtin = await call(context, 'export.preset.get', { name: 'glTF PBR Metal Roughness' });
  return call(context, 'export.preset.save', { preset: { name: 'Generated', maps: builtin.maps } });
};

export const states = [
  { when: /no saved camera in that slot/u,
    steps: Array.from({ length: 9 }, (_, index) => ['camera.add', { name: 'Sample ' + (index + 1) }]) },
  { when: /no user brush preset/u, steps: [['brush.preset.store', { name: 'Generated' }]] },
  { when: /(?:no user|unknown) export preset/u, steps: ownPreset },
  { when: /nothing to redo/u, steps: [['layer.add.paint', {}], ['edit.undo', {}]] },
  { when: /clipboard holds no effect/u, steps: [['effect.add.levels', {}], ['effect.copy', {}]] },
  { when: /layer clipboard is empty/u, steps: [['layer.copy', {}]] },
  { when: /no mask is copied/u, steps: [['mask.add.white', {}], ['mask.copy', {}]] },
  { when: /has no instances/u, steps: [['layer.instance', {}]] },
  { when: /has no swatches/u, steps: [['swatch.add', { color: '#3467a0' }]] },
  { when: /select a mask to paint on/u, steps: [['mask.add.white', {}]] },
  { when: /no effect is selected|no effect \d/u, steps: [['effect.add.levels', {}]] },
  { when: /has no mask/u, steps: [['mask.add.white', {}]] },
  { when: /is not a folder/u, steps: [['layer.add.group', { name: 'Samples' }]] },
  { when: /paint on a paint layer/u, steps: [['layer.add.paint', {}]] },
  { when: /enable the quick mask/u, steps: [['viewport.quickMask.toggleEdit', {}]] },
];
