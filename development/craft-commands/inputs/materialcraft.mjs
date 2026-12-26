import { basename, join } from 'node:path';
import { mustCall } from '../attempt.mjs';
import { inspectTool } from '../direct.mjs';
import { outsideFile, wrongType } from '../control.mjs';
import { call, contains, file, inputs, play, png, project } from './common.mjs';

const graph = { template: 'atomics', name: 'Audit Surface', size: 32, height: 32 };
export const media = ['pattern.png', 'shape.svg'];
const create = play(['file.new', graph]);
const select = play(['file.new', graph], ['edit.selectAll']);
// The engine's file commands are disabled for automation; setups use its own file tools.
async function savePackage(context, path) {
  await create(context);
  await mustCall(context, 'package_save', { path });
}
const save = context => savePackage(context, 'audit.mcraft');
const bitmap = async context => {
  await create(context);
  await mustCall(context, 'bitmap_import', { path: 'pattern.png', name: 'Sample Bitmap' });
};
const preset = play(['file.new', graph], ['graph.preset.save', { name: 'Audit Preset' }]);
const comment = play(['file.new', graph], ['graph.comment.add', { text: 'Draft note', at: [12, 24] }]);
const frame = play(['file.new', graph], ['graph.frame.add', { title: 'Draft frame', rect: [0, 0, 180, 120] }]);
const pin = play(['file.new', graph], ['graph.pin.add', { name: 'Draft pin', at: [24, 48] }]);
const exposed = play(['file.new', graph], ['graph.exposed.add', { id: 'strength', default: 0.25, min: 0, max: 1 }]);
const folder = play(['file.new', graph], ['folder.create', { name: 'Samples' }]);
const document = play(['file.new', graph], ['file.newPackage', { name: 'Second package' }]);
const type = 'graph.size';

export function controls(path) {
  return {
    wrongType: { ...wrongType(type, { width: 64, height: 64 }), setup: create },
    // The file commands are disabled for automation, so the folder limit is tried on the engine's own file tool.
    outside: outsideFile({ command: 'package_save', tool: true, setup: create, args: () => ({ path: 'control.mcraft' }) }, path + '.mcraft'),
  };
}

function identifier(setup) {
  const id = setup?.id ?? setup?.node ?? setup?.uid ?? setup?.comment?.id ?? setup?.frame?.id ?? setup?.pin?.id;
  if (typeof id !== 'number' && typeof id !== 'string') throw new Error('The setup did not reply with an identifier.');
  return id;
}

const annotation = (setup, params = {}) => ({ setup, params: context => ({ id: identifier(context.setup), ...params }) });
const inspect = inspectTool('session_inspect');
const edit = (params, expected, setup = create) => ({
  setup, params, inspection: inspect, compare: context => contains(context, expected),
});

const saveAs = { setup: create, params: { path: 'result.mcraft' }, files: file('result.mcraft', project) };
const saveView = { setup: create, params: { path: 'view.json' }, files: file('view.json', 'application/json') };

async function savedInput(context, name) {
  await savePackage(context, name);
  return { path: join(context.session.folders.output, name) };
}

// Only processor, FX-map and instance nodes hold a graph which can be opened for editing.
const processor = async context => {
  await create(context);
  const { id } = await call(context, 'graph.node.add', { def: 'pixel_processor', at: [120, 80] });
  await call(context, 'graph.select', { ids: [id] });
};

function editNode(context) {
  return { id: identifier(context.setup), param: 'color' };
}

const node = play(['file.new', graph], ['graph.node.add', { def: 'uniform', at: [120, 80] }]);
const undoStep = play(['file.new', graph], ['graph.rename', { name: 'Changed Surface' }], ['edit.finish']);
const starter = ids => {
  const entries = inputs(ids);
  return Object.fromEntries(Object.entries(entries).map(([id, input]) => [id, { ...input, setup: create }]));
};
const withSetup = (ids, setup, params = {}) =>
  Object.fromEntries(Object.entries(inputs(ids, params)).map(([id, input]) => [id, { ...input, setup }]));

export const commands = {
  ...starter(`
    edit.finish edit.selectAll explorer.copy graph.cook graph.delete graph.duplicate
    graph.properties graph.templates library.cache.clear library.reload material.info session.inspect
    view.3d.frame view.3d.outputs view.3d.reset view.3d.resetCamera view.3d.resetEnvironment
    view.3d.resetLights view.3d.resetMaterial
  `),
  ...withSetup('edit.copy edit.cut edit.delete edit.deleteRelink edit.duplicate edit.duplicateWithoutLinks edit.selectNone', select),
  ...withSetup('graph.node.disable graph.selectDownstream graph.selectUpstream', select),
  'graph.node.edit': { setup: processor },
  'edit.paste': { setup: play(['file.new', graph], ['edit.selectAll'], ['edit.copy']), params: { at: [220, 220] } },
  'edit.pasteWithoutLinks': { setup: play(['file.new', graph], ['edit.selectAll'], ['edit.copy']), params: { at: [220, 220], snapToGrid: true } },
  'edit.undo': { setup: undoStep, inspection: inspect, compare: context => contains(context, graph.name) },
  'edit.redo': {
    setup: async context => { await undoStep(context); await call(context, 'edit.undo'); },
    inspection: inspect, compare: context => contains(context, 'Changed Surface'),
  },
  'explorer.move': { setup: folder, params: { graph: 0, parent: 'Samples' } },
  'explorer.paste': { setup: play(['file.new', graph], ['explorer.copy', { graph: 0 }]) },
  'file.export': { setup: create, params: { dir: 'maps', format: 'png', size: 32, outputs: ['baseColor'], pattern: 'audit' },
    files: file('maps/audit.png', png) },
  'file.exportMaterial': { setup: create, params: { path: 'result.mcmat', graph: 0 } },
  'file.importBitmap': { setup: create, params: { path: 'pattern.png', name: 'Sample Bitmap' } },
  'file.importVector': { setup: create, params: { path: 'shape.svg', name: 'Sample Shape' } },
  'file.new': { params: graph, inspection: inspect, compare: context => contains(context, graph.name) },
  'file.newAtomicSample': {},
  'file.newPackage': { params: { name: 'Audit Package' } },
  'file.open': { setup: context => savedInput(context, 'open.mcraft'), params: context => context.setup },
  'file.reload': { setup: save, params: { discard: true } },
  'file.save': saveAs,
  'file.saveAll': { setup: async context => { await save(context); await call(context, 'graph.rename', { name: 'Changed Surface' }); },
    files: file('audit.mcraft', project) },
  'file.saveAs': saveAs,
  'file.saveCopyAs': saveAs,
  'folder.attributes': edit({ folder: 'Samples', description: 'Synthetic bitmaps' }, 'Synthetic bitmaps', folder),
  'folder.create': edit({ name: 'Samples' }, 'Samples'),
  ...withSetup('folder.properties folder.remove', folder, { folder: 'Samples' }),
  'folder.rename': edit({ folder: 'Samples', name: 'Swatches' }, 'Swatches', folder),
  'graph.align': { setup: select, params: { mode: 'left' } },
  'graph.annotation.select': { ...annotation(comment, { kind: 'comment' }) },
  'graph.attributes': edit({ label: 'Surface Sample', tags: 'synthetic' }, 'Surface Sample'),
  'graph.comment.add': edit({ text: 'Inspect this sample', at: [16, 24] }, 'Inspect this sample'),
  'graph.comment.delete': annotation(comment),
  'graph.comment.edit': annotation(comment, { text: 'Final note' }),
  'graph.context': { setup: create, params: { physicalSize: [0.2, 0.2, 0.01], tiling: [true, false] } },
  'graph.createFromSelection': { setup: select, params: { name: 'Nested Surface' } },
  'graph.exposed.add': edit({ id: 'strength', default: 0.25, min: 0, max: 1 }, 'strength'),
  'graph.exposed.delete': { setup: exposed, params: { id: 'strength' } },
  'graph.exposed.set': { setup: exposed, params: { id: 'strength', value: 0.75 } },
  'graph.format': { setup: create, params: { format: 'u16' } },
  'graph.frame.add': edit({ title: 'Sample stage', rect: [0, 0, 180, 120], color: [0.2, 0.4, 0.5, 1] }, 'Sample stage'),
  'graph.frame.delete': annotation(frame),
  'graph.frame.edit': annotation(frame, { title: 'Final frame' }),
  'graph.frame.move': annotation(frame, { by: [32, 24] }),
  'graph.grid.size': { setup: create, params: { size: 16 } },
  'graph.node.add': edit({ def: 'uniform', at: [120, 80], label: 'Sample node' }, 'Sample node'),
  'graph.node.base': annotation(node, { param: 'randomseed', value: 19, inheritance: 'absolute' }),
  'graph.node.info': annotation(node),
  'graph.node.parameterInfo': { setup: node, params: editNode },
  'graph.node.move': { setup: select, params: { by: [16, 24] } },
  'graph.node.rename': annotation(node, { label: 'Renamed node' }),
  'graph.node.reset': annotation(node),
  'graph.open': { setup: create, params: { graph: 0 } },
  // The inspection names a pin only as the annotation selection.
  'graph.pin.add': { setup: create, params: { name: 'Sample view', description: 'Graph origin', at: [0, 0] },
    inspection: inspect, compare: context => contains(context, { id: context.reply.id, kind: 'pin' }) },
  'graph.pin.delete': annotation(pin),
  'graph.pin.edit': annotation(pin, { description: 'Reference point', at: [16, 32] }),
  ...withSetup('graph.preset.apply graph.preset.delete', preset, { name: 'Audit Preset' }),
  'graph.preset.save': { setup: create, params: { name: 'Audit Preset' } },
  'graph.rename': edit({ name: 'Final Surface' }, 'Final Surface'),
  'graph.resource.add': {
    setup: bitmap,
    params: { resource: 'Sample Bitmap', at: [32, 64] },
  },
  'graph.seed': { setup: create, params: { seed: 19, inheritance: 'absolute' } },
  'graph.select': { setup: node, params: context => ({ ids: [identifier(context.setup)] }) },
  'graph.size': { setup: create, params: { width: 64, height: 32 } },
  'library.cache.configure': { params: { diskMib: 0, maxPreviews: 16 } },
  'library.functions': { params: { filter: 'float' } },
  'library.list': { params: { filter: 'uniform' } },
  'library.tree': { params: { canvas: 'material' } },
  'material.cook': { setup: create, params: { size: 32 } },
  // A new package takes the focus; package 0 is the one which was open before it.
  'package.activate': { setup: document, params: { document: 0 } },
  ...withSetup('package.close package.closeAll', create, { discard: true }),
  'session.environment': { setup: create, params: { timeSeconds: 0.25, uvTile: [0, 0] } },
  'session.history': { setup: create, params: { undoLimit: 24 } },
  'view.2d': { setup: create, params: { channel: 'rgba', tiled: true, sampler: [0.5, 0.5] } },
  'view.3d': { setup: create, params: { scene: 'sphere', exposure: 1, renderResolution: [32, 32] } },
  'view.2d.copyImage': { setup: play(['file.new', graph], ['view.2d', { channel: 'rgba' }]) },
  'view.3d.assign': { setup: node, params: context => ({ node: identifier(context.setup), channel: 'baseColor' }) },
  'view.3d.clear': { setup: play(['file.new', graph], ['view.3d.outputs', { reset: true }]) },
  'view.3d.exportGeometry': { setup: create, params: { path: 'mesh.obj' }, files: file('mesh.obj', 'text/x-obj') },
  // Saving a view state is disabled too, so there is no state file to prepare.
  'view.3d.loadState': { setup: create, params: { path: 'view.json' } },
  'view.3d.saveDefault': { setup: play(['file.new', graph], ['view.3d', { scene: 'sphere' }]) },
  'view.3d.saveRender': { setup: create, params: { path: 'preview.png' }, files: file('preview.png', png) },
  'view.3d.saveState': saveView,
  'view.3d.viewpoint': { setup: create, params: { name: 'top' } },
  'view.previewSize': { setup: create, params: { size: 64 } },
};

export const studio = {
  namespace: 'material',
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.mcraft',
  open: async (context, path) => { await mustCall(context, 'package_open', { path: basename(path) }); },
  source: { tool: 'material.generate', input: graph },
  cases: {
    'file.new': { tool: 'material.generate', input: graph, noSource: true },
    ...Object.fromEntries([
      'graph.attributes', 'graph.comment.add', 'graph.context', 'graph.exposed.add', 'graph.format', 'graph.frame.add',
      'graph.grid.size', 'graph.pin.add', 'graph.preset.save', 'graph.properties', 'graph.rename', 'graph.seed',
      'graph.size', 'material.info', 'session.history', 'view.previewSize',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspectTool('session_inspect');

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: select, relativePaths: true };

const opened = def => async context => {
  const { id } = await call(context, 'graph.node.add', { def, at: [200, 80] });
  await call(context, 'graph.select', { ids: [id] });
  return { id };
};

/** What a refused generated command is given to work on. */
export const states = [
  { when: /no Function Graph is open/u, steps: async context => {
    const { id } = await opened('pixel_processor')(context);
    await call(context, 'graph.node.edit', { id, param: 'color' });
  } },
  { when: /not an FX-Map/u, steps: opened('fx_map') },
];
