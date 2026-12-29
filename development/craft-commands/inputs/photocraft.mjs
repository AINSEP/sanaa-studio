import { basename } from 'node:path';
import { mustCall, parse, tool } from '../attempt.mjs';
import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, gains, inputs, loses, on } from './common.mjs';
import { statesFor } from './photocraft-states.mjs';

export const media = ['pattern.png'];
async function setup({ trace, session }) {
  const result = await trace.invoke(session, tool('doc_open', { path: 'pattern.png' }), 'setup');
  if (result.reason) throw new Error(result.reason);
  return parse(result.text);
}
const params = { width: 16, height: 16 };
const crop = { x: 4, y: 4, width: 24, height: 24 };
const newLayer = { name: 'Sample Ink' };
const withLayer = async context => {
  await setup(context);
  return call(context, 'layer.new.layer', newLayer);
};
const select = async context => {
  await setup(context);
  await call(context, 'select.rect', crop);
};
// One triangle in Photoshop's shape set format, so the import needs no file.
const triangleShapes = [
  'Y3VzaAAAAAIAAAABAAAACQBUAHIAaQBhAG4AZwBsAGUAAAAAAAAAAQAAANQkMDAwMDAwMDAtMDAwMC00MDAwLTgwMDAtMDAw',
  'MDAwMDAwMDAxAAAAAAAAAAAAAABkAAAAyAAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAA',
  'AAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAEAAAABAAAAAQAAAAEAAAABAAAAAQAAAAAIAQAAAAMAAAABAAAAA',
  'wAAAAEAAAADAAAAAAgDAAAAAgAAAAMAAAACAAAAAwAAAAIAAAAAAAA==',
].join('');
const duplicated = async context => {
  await setup(context);
  return call(context, 'layer.duplicate');
};
const onImage = params => ({ setup, params });
const onLayer = params => ({ setup: withLayer, params });
const onSelection = params => ({ setup: select, params });
const channel = 'Audit Alpha';
const withAlpha = async context => {
  await select(context);
  await call(context, 'channel.new', { name: channel, fill: 'selection' });
};
const withSpot = async context => {
  await select(context);
  await call(context, 'channel.newSpot', { name: 'Audit Spot', color: '#3159a2', fromSelection: true });
};
const snapshot = async context => {
  await setup(context);
  const made = await call(context, 'history.newSnapshot', { name: 'Audit Snapshot' });
  return made.snapshot;
};
const comp = 'Audit Layer Comp';
const withComp = async context => {
  await withLayer(context);
  await call(context, 'layerComp.new', { name: comp });
};
const inspect = inspectCommand('document.inspect');
const layerList = inspectCommand('layer.list', { flat: true });
const size = expected => ({ before, after }) => {
  const a = [before?.width, before?.height];
  const b = [after?.width, after?.height];
  return { ok: b.every((side, index) => side === expected[index]) && b.some((side, index) => side !== a[index]), before: a, after: b, expected };
};

export function controls(path) {
  return {
    // image.imageSize reads a wrong width as absent, so the control needs a command which insists on its input.
    wrongType: { ...wrongType('select.rect', { x: 0, y: 0, width: 8, height: 8 }), setup,
      bad: session => session.command('select.rect', { x: 'left', y: 'top', width: 'wide', height: 'tall' }) },
    outside: outsideFile({ command: 'doc_export', tool: true, setup,
      args: () => ({ path: 'control.png', format: 'png', index: 0 }) }, path + '.png'),
  };
}

const reads = inputs('actions.list channel.list command.list document.inspect jobs.list layer.list notes.list path.list pattern.list session.inspect slice.list swatches.list');
const adjustments = {
  blackWhite: { reds: 45, yellows: 65 }, brightnessContrast: { brightness: 12, contrast: 8 }, desaturate: {},
  equalize: {}, exposure: { exposure: 0.4, offset: 0.01, gamma: 1 }, hueSaturation: { hue: 12, saturation: -8 },
  invert: {}, levels: { inBlack: 8, inWhite: 245, gamma: 1.1 }, photoFilter: { filter: 'sepia', density: 20 },
  posterize: { levels: 5 }, threshold: { level: 140 }, vibrance: { vibrance: 14, saturation: 3 },
};

export const commands = {
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  ...Object.fromEntries(Object.entries(adjustments).map(([id, params]) => ['image.adjustments.' + id, onImage(params)])),
  // PhotoCraft refuses these only when they name a file, so each is asked without one.
  'edit.assignProfile': onImage({ profile: 'srgb' }),
  'image.adjustments.colorLookup': onImage({ lut: 'warm' }),
  'layer.newAdjustmentLayer.colorLookup': onImage({ lut: 'warm' }),
  'filter.distort.displace': { setup: duplicated,
    params: ({ setup: copy }) => ({ horizontal: 4, vertical: 4, mapDocument: 0, mapLayer: copy.layer }) },
  'shape.presets.importCsh': onImage({ data: triangleShapes, group: 'Audit Shapes' }),
  'file.new': { params: { width: 32, height: 24, name: 'Audit Picture', background: '#d1cbb6' } },
  'file.close': onImage({ save: 'discard' }),
  'file.fileInfo': onImage({ title: 'Audit Picture', description: 'Generated pattern' }),
  'image.imageSize': { ...onImage(params), inspection: inspect, compare: size([16, 16]) },
  'image.canvasSize': { ...onImage({ width: 40, height: 48, anchor: 'center' }), inspection: inspect, compare: size([40, 48]) },
  'image.crop': { ...onImage(crop), inspection: inspect, compare: size([24, 24]) },
  'channel.new': onSelection({ name: channel, fill: 'selection' }),
  'channel.delete': on(withAlpha, { channel }, loses('channel.list', channel)),
  'channel.duplicate': on(withAlpha, { channel, name: 'Copied Alpha' }, gains('channel.list', 'Copied Alpha')),
  'channel.options': on(withAlpha, { channel, opacity: 65 }),
  'channel.rename': on(withAlpha, { channel, name: 'Renamed Alpha' }, gains('channel.list', 'Renamed Alpha')),
  'channel.target': on(withAlpha, { channel }),
  'channel.mergeSpot': on(withSpot, { channel: 'Audit Spot' }),
  'select.loadSelection': on(withAlpha, { channel, operation: 'new' }),
  'select.saveSelection': onSelection({ channel: 'new', name: channel }),
  'history.deleteSnapshot': on(snapshot, id => ({ snapshot: id })),
  'history.renameSnapshot': on(snapshot, id => ({ snapshot: id, name: 'Renamed Snapshot' })),
  'history.selectSnapshot': on(snapshot, id => ({ snapshot: id })),
  'history.setSource': on(snapshot, id => ({ snapshot: id })),
  'layerComp.apply': on(withComp, { comp }),
  'layerComp.delete': on(withComp, { comp }, loses('layerComp.list', comp)),
  'layerComp.duplicate': on(withComp, { comp }),
  'layerComp.rename': on(withComp, { comp, name: 'Renamed Comp' }, gains('layerComp.list', 'Renamed Comp')),
  'layerComp.setComment': on(withComp, { comp, comment: 'Audit comment' }, gains('layerComp.list', 'Audit comment')),
  'layerComp.setOptions': on(withComp, { comp, name: 'Renamed Comp' }, gains('layerComp.list', 'Renamed Comp')),
  'layerComp.update': on(withComp, { comp, what: 'appearance' }),
  'image.trim': onImage({ basedOn: 'topLeft' }),
  'layer.new.layer': { ...onImage(newLayer), inspection: layerList, compare: context => contains(context, newLayer.name) },
  'layer.new.group': onImage({ name: 'Sample Stack' }),
  'layer.new.artboard': onImage({ rect: [0, 0, 32, 32], name: 'Sample Board', background: 'white' }),
  'layer.new.frame': onImage({ x: 4, y: 4, width: 24, height: 24, shape: 'ellipse' }),
  'layer.new.layerViaCopy': onSelection({}),
  'layer.new.layerViaCut': onSelection({}),
  'layer.newFillLayer.solidColor': onImage({ color: '#3159a2' }),
  'layer.newFillLayer.gradient': onImage({ from: '#3159a2', to: '#fcb450', angle: 45, style: 'linear' }),
  ...Object.fromEntries(Object.entries(adjustments).filter(([id]) => !['desaturate', 'equalize'].includes(id))
    .map(([id, params]) => ['layer.newAdjustmentLayer.' + id, onImage(params)])),
  'layer.renameLayer': onLayer({ name: 'Renamed Ink' }),
  'layer.delete': onLayer({}),
  'layer.duplicate': onImage({}),
  'layer.select': onLayer({ name: newLayer.name }),
  'layer.selectAbove': onLayer({}),
  'layer.selectBelow': onLayer({}),
  'layer.selectTop': onLayer({}),
  'layer.selectBottom': onLayer({}),
  'select.all': onImage({}),
  'select.rect': onImage(crop),
  'select.deselect': onSelection({}),
  'select.inverse': onSelection({}),
  'select.modify.contract': onSelection({ radius: 2 }),
  'select.modify.expand': onSelection({ radius: 2 }),
  'edit.copy': onSelection({}),
  'edit.cut': onSelection({}),
  'edit.paste': { setup: async context => { await select(context); await call(context, 'edit.copy'); } },
  'edit.fill': onSelection({ contents: 'color', color: '#e3a545' }),
  'edit.undo': onLayer({}),
  'edit.redo': { setup: async context => { await withLayer(context); await call(context, 'edit.undo'); } },
};

export const studio = {
  namespace: 'photo', source: 'pattern.png', options: { format: 'png' },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.png',
  open: async (context, path) => { await mustCall(context, 'doc_open', { path: basename(path) }); },
  cases: {
    'image.imageSize': { tool: 'photo.resize', input: params, dimensions: [16, 16] },
    'image.crop': { tool: 'photo.crop', input: crop, dimensions: [24, 24] },
    ...Object.fromEntries([
      'document.inspect', 'image.canvasSize', 'image.adjustments.invert', 'image.adjustments.hueSaturation', 'image.adjustments.levels',
      'image.adjustments.brightnessContrast', 'image.adjustments.posterize', 'image.adjustments.threshold',
      'layer.new.layer', 'layer.new.group', 'layer.newFillLayer.solidColor', 'layer.list', 'select.all', 'select.rect', 'channel.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: withLayer, relativePaths: true };

export const states = statesFor(crop);
