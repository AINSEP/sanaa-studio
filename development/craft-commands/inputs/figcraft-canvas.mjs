// Reviewed FigCraft layer, vector, motion, text, image, file, variable, annotation and tab commands.
// Each setup continues the ordinary document: a new file holding rectangle 2.
import { pixel } from '../values.mjs';
import { becomes, call, on, output, play, readable } from './common.mjs';

const made = async (context, command, params) => (await call(context, command, params)).id;
const start = play(['file.new', { name: 'Audit Vectors' }],
  ['shape.rectangle', { x: 12, y: 12, width: 64, height: 48, name: 'Sample Rectangle', props: { fill: '#40609c' } }]);
const fresh = (setup = () => ({})) => async context => { await start(context); return setup(context); };
const rect = fresh();
const after = (...steps) => fresh(async context => { await play(...steps)(context); return {}; });
const ellipse = async context => made(context, 'shape.ellipse', { x: 24, y: 24, width: 32, height: 20, name: 'Sample Ellipse' });
const pair = fresh(async context => {
  const id = await ellipse(context);
  await call(context, 'select.all', {});
  return { ellipse: id };
});
// Two selected layers side by side, so that there is a gap between them.
const apart = fresh(async context => {
  const id = await made(context, 'shape.ellipse', { x: 120, y: 12, width: 32, height: 32 });
  await call(context, 'select.all', {});
  return { ellipse: id };
});
const layer = (pick, id = 2) => ({ read: 'node.get', params: { id, depth: 0 }, pick });
const frame = fresh(async context => ({ id: await made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160 }) }));
const stacked = fresh(async context => {
  const id = await made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160 });
  await call(context, 'layout.add', { ids: [id] });
  return { id };
});
const grouped = fresh(async context => {
  await ellipse(context);
  await call(context, 'select.all', {});
  return { id: await made(context, 'object.group', {}) };
});
const text = fresh(async context => ({ id: await made(context, 'text.create', { text: 'Sample text', x: 20, y: 90, width: 120 }) }));
const selected = id => ({ ids: [id] });

export const layers = {
  'arrange.reorder': on(apart, ids => ({ source: 2, target: ids.ellipse })),
  'arrange.spacing': on(apart, { horizontal: 8 }),
  'bool.intersectEach': on(pair),
  'bool.subtractEach': on(pair),
  'fill.paste': on(after(['fill.copy', {}])),
  'fill.pattern': on(fresh(async context => {
    const id = await ellipse(context);
    await call(context, 'select.set', { ids: [2] });
    return { ellipse: id };
  }), ids => ({ source: ids.ellipse })),
  'layers.reparent': on(frame, ids => ({ ids: [2], parent: ids.id })),
  'node.reparent': on(frame, ids => ({ ids: [2], parent: ids.id })),
  'layout.setTrack': on(fresh(async context => {
    const id = await made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160 });
    await call(context, 'layout.add', { ids: [id], direction: 'grid' });
    return { id };
  }), ids => ({ ids: [ids.id], axis: 'columns', index: 0, sizing: 'fixed', value: 40 })),
  'measure.padding': on(stacked, ids => ({ id: ids.id })),
  'measure.distances': on(fresh(async context => {
    const id = await ellipse(context);
    await call(context, 'select.set', { ids: [2] });
    return { ellipse: id };
  }), ids => ({ to: ids.ellipse })),
  'node.set': on(rect, { id: 2, name: 'Renamed Layer' }, becomes(layer(node => node.name), 'Renamed Layer')),
  'object.convertToFrame': on(grouped, ids => selected(ids.id)),
  'object.convertToGroup': on(fresh(async context => {
    const id = await made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160 });
    await call(context, 'layers.reparent', { ids: [2], parent: id });
    return { id };
  }), ids => selected(ids.id)),
  'object.convertToSection': on(frame, ids => selected(ids.id)),
  'object.opacityKeys': on(rect, { digits: '5' }, becomes(layer(node => node.opacity), 0.5)),
  'object.setThumbnail': on(frame, ids => selected(ids.id)),
  'dev.compare': on(fresh(async context => {
    const id = await made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160 });
    await call(context, 'file.saveVersion', { name: 'Before' });
    const versions = await call(context, 'version.list', {});
    return { id, version: versions[0].id };
  }), ids => ({ id: ids.id, version: ids.version })),
  'dev.focus': on(frame, ids => ({ id: ids.id })),
  'edit.pasteCss': on(rect, { css: '.sample { width: 40px; height: 30px; background: #ff0000; }' }),
  'file.reopenClosed': on(fresh(async context => {
    await call(context, 'file.saveAs', { path: output(context.session, 'closed.figcraft') });
    await call(context, 'file.close', {});
    return {};
  })),
  'tool.crosshair': on(after(['tool.rectangle', {}])),
  'tool.place': on(after(['tool.rectangle', {}])),
  'tool.ink': on(rect, { tool: 'marker' }),
  'command.batch': on(rect, { commands: [{ command: 'node.set', params: { id: 2, name: 'Batched' } }] },
    becomes(layer(node => node.name), 'Batched')),
  'pref.shortcut': on(rect, { id: 'file.new', keys: ['Shift+Cmd+L'], replace: true }),
  'pref.userName': on(rect, { name: 'Sample Person' }),
  'document.setPluginData': on(rect, { plugin: 'sample', key: 'note', value: 'Sample' }),
  'icons.sketch': on(rect, { strokes: [[[0, 0], [10, 0], [10, 10], [0, 10]]] }),
};

const triangle = 'M0 0 L40 0 L40 40 Z';
const editing = fresh(async context => {
  await call(context, 'vector.edit.begin', {});
  await call(context, 'vector.edit.selectAll', {});
  return {};
});
const stroked = fresh(async context => {
  await call(context, 'stroke.add', { ids: [2] });
  await call(context, 'vector.edit.begin', {});
  return {};
});
const overlapping = pair;

export const vectors = {
  'vector.create': on(rect, { path: triangle, x: 100, y: 100 }),
  'vector.reverseLoop': on(fresh(async context => ({ id: await made(context, 'vector.create', { path: triangle, x: 100, y: 100 }) })),
    ids => ({ id: ids.id, region: 0, loop: 0 })),
  'vector.edit.addVertex': on(editing, { segment: 0, t: 0.5 }),
  'vector.edit.bend': on(editing, { segment: 0, t: 0.5, x: 44, y: 4 }),
  'vector.edit.connect': on(editing, { a: 0, b: 2 }),
  'vector.edit.cut': on(editing, { segment: 0 }),
  'vector.edit.moveHandles': on(editing, { dx: 4, dy: 4, handles: [[0, true]] }),
  'vector.edit.setHandle': on(editing, { segment: 0, start: true, x: 4, y: 4 }),
  'vector.edit.widthPoint': on(stroked, { action: 'add', t: 0.5, width: 6 }),
  'shapeBuilder.merge': on(overlapping, { points: [[30, 30]] }),
  'shapeBuilder.remove': on(overlapping, { points: [[30, 30]] }),
  'stroke.brush': on(after(['stroke.add', { ids: [2] }]), { ids: [2], preset: 'taper' }),
};

const opacity = { node: 2, property: 'Opacity' };
const keyed = after(['motion.keyframe', { ids: [2], property: 'Opacity', time: 0, value: { Scalar: 0.5 } }]);
const two = fresh(async context => {
  const made2 = async (x, offset) => {
    const id = await made(context, 'frame.create', { x, y: 120, width: 200, height: 160 });
    await call(context, 'shape.rectangle', { x: offset, y: 10, width: 20, height: 20, name: 'Mover', parent: id });
    return id;
  };
  return { from: await made2(120, 10), to: await made2(360, 120) };
});
const sound = fresh(async context => {
  const track = await call(context, 'motion.audio', { path: context.session.paths.input['rag.ogg'] });
  return { id: track.id };
});

export const motion = {
  'motion.keyframe': on(rect, { ids: [2], property: 'Opacity', time: 0, value: { Scalar: 0.5 } }),
  'motion.keyframeDelete': on(keyed, { ...opacity, time: 0 }),
  'motion.keyframeEase': on(keyed, { ...opacity, time: 0, ease: 'Linear' }),
  'motion.keyframeMove': on(keyed, { ...opacity, time: 0, to: 100 }),
  'motion.track': on(keyed, opacity),
  'motion.fromStates': on(two, ids => ({ from: ids.from, to: ids.to })),
  'motion.audio': on(rect, (ids, { session }) => ({ path: session.paths.input['rag.ogg'] })),
  'motion.audioUpdate': on(sound, ids => ({ id: ids.id, volume: 0.5 })),
};

export const texts = {
  'text.fit': on(text, ids => selected(ids.id)),
  'text.maxLines': on(text, ids => ({ ids: [ids.id], lines: 2 })),
  'text.paragraphIndent': on(text, ids => ({ ids: [ids.id], indent: 4 })),
  'text.paragraphSpacing': on(text, ids => ({ ids: [ids.id], spacing: 4 })),
  'text.clearStandIn': on(rect, { all: true }),
  'text.onPath': on(fresh(async context => ({ text: await made(context, 'text.create', { text: 'Along the path', x: 20, y: 90 }) })),
    ids => ({ text: ids.text, path: 2 })),
};

const picture = fresh(async context => ({
  id: await made(context, 'image.place', { path: context.session.paths.input['pattern.png'], x: 100, y: 20 }),
}));
const preset = fresh(async context => {
  await call(context, 'image.place', { data: pixel, x: 100, y: 20, width: 40, height: 40 });
  await call(context, 'image.savePreset', { name: 'Sample', filters: { exposure: 0.2 } });
  return {};
});

export const images = {
  'image.adjust': on(picture, ids => ({ ids: [ids.id], preset: 'vivid' })),
  'image.cropZoom': on(picture, ids => ({ ids: [ids.id], zoom: 2 })),
  'image.cropRatio': on(picture, ids => ({ ids: [ids.id], ratio: '1:1' })),
  'image.data': on(picture, ids => ({ ids: [ids.id] })),
  'image.savePreset': on(picture, { name: 'Sample', filters: { exposure: 0.2 } }),
  'image.deletePreset': on(preset, { name: 'Sample' }),
  'image.vectorize': on(picture, ids => selected(ids.id)),
  'image.applySourceRenditions': on(rect, { imageRenditions: [] }),
  'image.matchSourceRenditions': on(rect, (ids, { session }) => ({ path: session.paths.input['shape.svg'] })),
};

// A file the engine wrote, copied to the folder it may read from.
const written = (command, name, params = {}) => fresh(async context => {
  const path = output(context.session, name);
  await call(context, command, { path, ...params });
  return { path: await readable(context, path) };
});
const saved = written('file.saveAs', 'saved.figcraft');

export const files = {
  'file.open': on(saved, ids => ({ path: ids.path })),
  'file.import': on(saved, ids => ({ path: ids.path })),
  'file.recover': on(saved, ids => ({ path: ids.path })),
  'file.placeImage': on(rect, (ids, { session }) => ({ path: session.paths.input['pattern.png'] })),
  'file.newFromTemplate': on(rect, { template: 'mobile-app' }),
  'pref.shortcutsImport': on(written('pref.shortcutsExport', 'shortcuts.json'), ids => ({ path: ids.path })),
};

async function values(context) {
  const collection = await made(context, 'variable.createCollection', { name: 'Sample' });
  await call(context, 'variable.addMode', { collection, name: 'Dark' });
  return { collection, variable: await made(context, 'variable.create', { collection, name: 'Size', type: 'number', value: 4 }) };
}
const variables = fresh(values);
const annotated = after(['annotation.add', { label: 'Sample' }]);
const annotations = { read: 'annotation.list', pick: reply => JSON.stringify(reply).includes('Revised') };

export const records = {
  'variable.import': on(fresh(async context => {
    await values(context);
    return { exported: await call(context, 'variable.export', {}) };
  }), ids => ({ variables: ids.exported.text })),
  'variable.moveMode': on(variables, ids => ({ collection: ids.collection, mode: 'Dark', to: 0 })),
  'annotation.add': on(rect, { label: 'Sample' }),
  'annotation.edit': on(annotated, { index: 0, label: 'Revised' }, becomes(annotations, true)),
  'annotation.editCategory': on(fresh(async context => ({ id: await made(context, 'annotation.addCategory', { name: 'Sample' }) })),
    ids => ({ id: ids.id, name: 'Renamed' })),
  'devMode.addMeasurement': on(rect, { side: 'top' }),
  'devResource.add': on(rect, { url: 'https://example.com' }),
  'devResource.edit': on(after(['devResource.add', { url: 'https://example.com' }]), { index: 0, name: 'Docs' }),
};

const tabs = fresh(async context => {
  await call(context, 'file.new', { name: 'Second' });
  return {};
});
const group = fresh(async context => {
  await call(context, 'file.new', { name: 'Second' });
  const made3 = await made(context, 'tabGroup.create', { tabs: [0, 1], name: 'Sample' });
  await call(context, 'file.new', { name: 'Third' });
  return { group: made3 };
});

export const tabGroups = {
  'tabGroup.create': on(tabs, { tabs: [0, 1] }),
  'tabGroup.add': on(group, ids => ({ group: ids.group, tabs: [3] })),
  'tabGroup.set': on(group, ids => ({ group: ids.group, name: 'Renamed' })),
  'tabGroup.ungroup': on(group, ids => ({ group: ids.group })),
  'tabGroup.remove': on(group, { tabs: [1] }),
};

const computed = fresh(async context => ({ id: await made(context, 'text.create', { text: '12 * 4', x: 20, y: 90 }) }));
const section = fresh(async context => {
  const id = await made(context, 'frame.create', { x: 120, y: 120, width: 200, height: 160 });
  await call(context, 'object.convertToSection', { ids: [id] });
  return { id };
});
const variants = fresh(async context => {
  const first = await made(context, 'component.create', { ids: [2] });
  const other = await made(context, 'shape.rectangle', { x: 120, y: 12, width: 40, height: 40 });
  const second = await made(context, 'component.create', { ids: [other] });
  await call(context, 'component.combineVariants', { ids: [first, second] });
  await call(context, 'select.set', { ids: [2] });
  return {};
});
const linkedCode = fresh(async context => {
  const id = await made(context, 'component.create', { ids: [2] });
  await call(context, 'codeConnect.set', { id });
  const exported = await call(context, 'codeConnect.export', {});
  return { json: exported.text ?? exported };
});

export const others = {
  'codeConnect.import': on(linkedCode, ids => ({ json: ids.json })),
  'document.followLink': on(rect, { url: 'https://example.com' }),
  'frame.addBeside': on(frame, ids => ({ id: ids.id })),
  'guide.remove': on(after(['guide.add', { vertical: true, offset: 10 }]), { index: 0 }),
  'inspect.compare': on(frame, ids => ({ id: ids.id, data: pixel })),
  'motion.clip': on(rect, { ids: [2], kind: 'Opacity' }),
  'proto.presentOptions': on(rect, { scale: 'fill' }),
  'responsive.set': on(frame, ids => ({ ids: [ids.id], viewport: 'mobile' })),
  'section.toggleContents': on(section, ids => ({ ids: [ids.id] })),
  'select.matchingVariants': on(variants),
  'text.calculate': on(computed, ids => ({ ids: [ids.id] })),
};
