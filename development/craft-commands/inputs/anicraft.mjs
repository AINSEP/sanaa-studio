import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, gains, inputs, on, output, play, png, project } from './common.mjs';

const stage = { width: 128, height: 96, fps: 12 };
const setup = play(['file.new', stage]);
const layer = play(['file.new', stage], ['layer.new', { name: 'Sample Layer' }]);
const guide = play(['file.new', stage], ['view.guide_add', { axis: 'vertical', at: 24 }]);
const scene = play(['file.new', stage], ['scene.new', { name: 'Second Scene' }]);
const drawing = async context => {
  await setup(context);
  await call(context, 'file.import', { path: context.session.paths.input['shape.svg'], x: 32, y: 24 });
};
const save = context => ({ path: output(context.session, 'audit.anicraft') });
const saved = { setup: drawing, params: save, files: file('audit.anicraft', project) };
export const media = ['shape.svg', 'pattern.png', 'rag.ogg'];
const withDoc = ids => Object.fromEntries(Object.entries(inputs(ids)).map(([id, spec]) => [id, { ...spec, setup }]));
const onLayer = params => ({ setup: layer, params });
const inspect = inspectCommand('doc.info');
const rectangle = ['draw.rect', { x: 8, y: 8, w: 32, h: 32 }];
const symbolDrawing = play(rectangle, ['edit.select_all', {}]);
const makeSymbol = async context => {
  await symbolDrawing(context);
  const made = await call(context, 'modify.convert_to_symbol', { name: 'Audit Symbol' });
  return made.result.symbol;
};
const withSymbol = async context => {
  await setup(context);
  return makeSymbol(context);
};
const withSymbolFolder = async context => {
  const symbol = await withSymbol(context);
  const { result } = await call(context, 'library.new_folder', { name: 'Audit Folder' });
  return { symbol, folder: result.folder };
};
const editingSymbol = async context => {
  const symbol = await withSymbol(context);
  await call(context, 'symbol.edit', { symbol });
};
const framed = async context => {
  await drawing(context);
  await call(context, 'timeline.insert_frame', { frame: 0, count: 6 });
  await call(context, 'timeline.insert_keyframe', { frame: 3 });
};

export function controls(path) {
  return {
    wrongType: { ...wrongType('doc.set_stage', { width: 96, height: 96 }), setup },
    outside: outsideFile({ command: 'file.save_as', setup: drawing, args: save }, path + '.anicraft'),
  };
}

export const commands = {
  ...withDoc(`
    actions.list bone.info camera.info data.list doc.info ease.list file.export_formats file.recent_list
    script.list swatch.list view.aids
  `),
  'file.recovery_list': { setup, params: ({ session }) => ({ dir: session.folders.input }) },
  'file.new': { params: stage },
  'file.save': saved,
  'file.save_as': saved,
  'file.import': { setup, params: ({ session }) => ({ path: session.paths.input['shape.svg'], x: 32, y: 24 }) },
  'file.import_to_library': { setup, params: ({ session }) => ({ path: session.paths.input['pattern.png'], name: 'Sample Raster' }) },
  'file.export_png': {
    setup: drawing, params: context => ({ path: output(context.session, 'frame.png'), frame: 0, scale: 1 }),
    files: file('frame.png', png),
  },
  'doc.set_stage': { setup, params: { width: 144, height: 120, fps: 15, background: '#303848' } },
  'layer.new': { setup, params: { name: 'Sample Layer' }, inspection: inspect, compare: context => contains(context, 'Sample Layer') },
  'layer.new_folder': { setup, params: { name: 'Sample Layers' } },
  'layer.select': { setup: layer, params: { index: 0, select: true } },
  'layer.properties': onLayer({}),
  'layer.rename': onLayer({ name: 'Ink' }),
  'layer.set_attached': onLayer({ attached: true }),
  'layer.set_color': onLayer({ color: '#4769a0' }),
  'layer.set_depth': onLayer({ depth: 20 }),
  'layer.set_height': onLayer({ height: 200 }),
  'layer.set_onion': onLayer({ onion: true }),
  'layer.set_opacity': onLayer({ opacity: 70 }),
  'layer.set_properties': onLayer({ name: 'Key Drawing', opacity: 80, visible: true, locked: false }),
  'layer.set_type': onLayer({ type: 'guide' }),
  'layer.toggle_lock': onLayer({}),
  'layer.toggle_outline': onLayer({}),
  'layer.toggle_visible': onLayer({}),
  'scene.new': { setup, params: { name: 'Second Scene' } },
  'scene.duplicate': { setup: scene },
  'scene.rename': { setup: scene, params: { name: 'End Scene' } },
  'scene.select': { setup: scene, params: { scene: 0 } },
  'scene.prev': { setup: scene },
  'scene.delete': on(scene, { scene: 1 }),
  'scene.move_up': on(scene, { scene: 1 }),
  'scene.move_down': on(scene, { scene: 0 }),
  'scene.next': on(play(['file.new', stage], ['scene.new', { name: 'Second Scene' }], ['scene.select', { scene: 0 }])),
  'library.duplicate': on(withSymbol, symbol => ({ symbol, name: 'Audit Copy' }), gains('library.items', 'Audit Copy')),
  'library.rename': on(withSymbol, symbol => ({ symbol, name: 'Renamed Symbol' }), gains('library.items', 'Renamed Symbol')),
  'library.move': on(withSymbolFolder, ({ symbol, folder }) => ({ items: [{ symbol }], to: folder })),
  'library.place': on(withSymbol, symbol => ({ symbol, x: 60, y: 48 })),
  'symbol.edit': on(withSymbol, symbol => ({ symbol })),
  'symbol.exit': on(editingSymbol),
  'symbol.set_kind': on(withSymbol, symbol => ({ symbol, kind: 'movie_clip' })),
  'symbol.set_scale_grid': on(withSymbol, symbol => ({ symbol, on: true })),
  'timeline.clear_keyframe': on(framed, { frame: 3 }),
  'timeline.remove_frame': on(framed, { frame: 2, count: 1 }),
  'timeline.insert_frame': { setup: drawing, params: { frame: 0, count: 6 } },
  'timeline.insert_keyframe': { setup: drawing, params: { frame: 3, count: 1 } },
  'timeline.insert_blank_keyframe': { setup: drawing, params: { frame: 4, count: 1 } },
  'timeline.goto': { setup: drawing, params: { frame: 0 } },
  'timeline.first_frame': { setup: drawing },
  'view.grid_set': { setup, params: { spacing: 12, color: '#426b96', show: true, snap: true } },
  'view.grid_show': { setup, params: { on: true } },
  'view.grid_snap': { setup, params: { on: true } },
  'view.guide_add': { setup, params: { axis: 'vertical', at: 24 } },
  'view.guide_move': { setup: guide, params: { index: 0, at: 36 } },
  'view.guide_delete': { setup: guide, params: { index: 0 } },
  'view.guides_clear': { setup: guide },
  'view.guides_lock': { setup: guide, params: { on: true } },
  'view.guides_show': { setup: guide, params: { on: true } },
  'view.rulers': { setup, params: { on: true } },
  'view.snap_pixels': { setup, params: { on: true } },
  'view.hide_edges': { setup: drawing, params: { on: true } },
};

export const studio = {
  namespace: 'anim',
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.anicraft',
  open: (context, path) => call(context, 'file.open', { path }).then(() => undefined),
  sourceDocument: { sourceRecipe: drawing, save: context => ({ command: 'file.save_as', params: save(context), file: 'audit.anicraft' }), mime: project },
  cases: {
    'file.export_png': { tool: 'anim.export', input: { format: 'png', frame: 0 } },
    ...Object.fromEntries([
      'doc.info', 'doc.set_stage', 'layer.new', 'layer.new_folder', 'scene.new', 'timeline.goto', 'timeline.insert_frame',
      'view.aids', 'view.grid_set', 'view.guide_add', 'view.rulers', 'view.hide_edges', 'camera.info', 'actions.list', 'swatch.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: layer };

// Three drawing objects, all selected. Their reply names the last one.
const objects = async context => {
  let made;
  for (const x of [8, 40, 72]) made = await call(context, 'draw.rect', { x, y: 12, w: 24, h: 24, object: true });
  await call(context, 'edit.select_all');
  return { id: made.result.element, element: made.result.element };
};
const box = rectangle;
const tween = command => [box, [command, {}]];
/** A tween over twelve frames; `changes` alter the object on the last one. */
const spanned = (command, extend, ...changes) => [box, [extend, { frame: 11 }],
  [command, { frame: 0 }], ['timeline.goto', { frame: 11 }], ...changes, ['timeline.goto', { frame: 0 }]];
const moved = [['edit.select_all', {}], ['element.translate', { dx: 40, dy: 20 }]];

/** What a refused generated command is given to work on. */
export const states = [
  { when: /clipboard is empty/u, steps: async context => { await objects(context); await call(context, 'edit.copy'); } },
  { when: /nothing is selected|select two or more|select at least|select a shape|select something/u, steps: objects },
  { when: /object doesn't move yet|not between two property keyframes/u,
    steps: spanned('timeline.create_motion_tween', 'timeline.insert_frame', ...moved) },
  { when: /is not in a motion tween/u, steps: spanned('timeline.create_motion_tween', 'timeline.insert_frame') },
  { when: /is not in a shape tween/u, steps: spanned('timeline.create_shape_tween', 'timeline.insert_keyframe') },
  { when: /has no tween/u, steps: tween('timeline.create_tween') },
  { when: /is not on the active layer/u, steps: objects },
  { when: /not an armature layer|no bone /u, steps: async context => {
    const from = await objects(context);
    const to = await call(context, 'draw.ellipse', { x: 40, y: 56, w: 24, h: 24, object: true });
    return call(context, 'bone.add', { from: from.id, to: to.result.element });
  } },
  { when: /the Library has no symbol/u,
    steps: [box, ['edit.select_all', {}], ['modify.convert_to_symbol', { name: 'Sample Symbol' }]] },
  { when: /param 'sound' must be/u, steps: async context => {
    const made = await call(context, 'file.import_to_library', { path: context.session.paths.input['rag.ogg'] });
    return { sound: made.result.sound ?? made.result.id };
  } },
  { when: /this scene has no camera/u, steps: [['camera.add', {}]] },
  { when: /no brush named|no brushes of your own/u, steps: [['brush.preset_save', { name: 'Generated' }]] },
  { when: /no ease is saved as/u, steps: [['ease.save', { name: 'Generated', easing: { classic: 50 } }]] },
  { when: /no ease has been copied/u, steps: [...tween('timeline.create_tween'), ['ease.copy', {}]] },
  { when: /nothing to redo/u, steps: [box, ['edit.undo', {}]] },
  { when: /movie clip or button|symbol instance/u, steps: async context => {
    // A new layer, because nothing can be drawn on an armature layer an earlier state may have made active.
    await call(context, 'layer.new', { name: 'Clip Layer' });
    await objects(context);
    return call(context, 'modify.convert_to_symbol', { name: 'Sample Clip', kind: 'movie_clip' });
  } },
  { when: /save the document first/u, steps: async context => {
    await call(context, 'file.save_as', save(context));
  } },
  { when: /text block|selection has no text/u, steps: [['text.create', { text: 'Sample', x: 8, y: 8 }]] },
  { when: /just one shape or bitmap/u, steps: async context => {
    const made = await call(context, 'draw.rect', { x: 8, y: 56, w: 24, h: 24, object: true });
    return call(context, 'element.select', { ids: [made.result.element] });
  } },
  { when: /select what to group|select the shapes|select a group/u, steps: objects },
  { when: /no data table named/u, steps: [['data.set_table', { name: 'Generated', columns: [{ name: 'Generated', values: [1, 2] }] }]] },
  { when: /no symbol with id/u, steps: async context => ({ symbol: await makeSymbol(context) }) },
  { when: /Discard unsaved changes/u, steps: async context => {
    await call(context, 'file.save_as', save(context));
  } },
];
