// Reviewed EffectCraft inputs for commands which need a marker, mask, shape group, style, template or saved file.
import { call, gains, loses, on, output, play, readable, writes } from './common.mjs';

const comp = ['comp.new', { name: 'Audit Comp', width: 64, height: 64, frameRate: 24, duration: 1 }];
const top = { layer: '#1' };
const chosen = ['layer.select', { layers: ['#1'] }];
const solid = name => ['layer.newSolid', { name, width: 32, height: 32 }];
const layered = [comp, solid('Audit Solid'), chosen];
const two = [comp, solid('Audit Under'), solid('Audit Over')];
const keyAt = (time, value) => ['prop.addKey', { ...top, path: 'transform/opacity', time, value }];
const keyed = [...layered, keyAt(0, 40), keyAt(0.5, 100), ['keys.selectAll', { layers: ['#1'] }]];
const then = (...steps) => play(...layered, ...steps);

const note = 'Audit marker';
const marked = then(['layer.addMarker', { layers: ['#1'], time: 0.25, comment: note }]);

const masked = async context => {
  await then()(context);
  const made = await call(context, 'mask.new', { ...top, vertices: [[4, 4], [28, 4], [28, 28], [4, 28]], closed: true });
  return made.mask ?? made.id;
};
const feathered = async context => {
  const mask = await masked(context);
  await call(context, 'mask.featherPoint.add', { ...top, mask, segment: 0, t: 0.5, radius: 3 });
  return mask;
};
const onMask = params => mask => ({ ...top, mask, ...params });
const vertex = mask => ({ ...top, mask, index: 0 });

const grouped = async context => {
  await play(comp, ['layer.newShape', { kind: 'rect', stroke: '#e3a545', strokeWidth: 2 }], chosen)(context);
  return (await call(context, 'layer.addShapeItem', { kind: 'group' })).uid;
};
const onGroup = params => prop => ({ ...top, prop, ...params });

const styled = then(['layer.style.add', { style: 'dropShadow' }]);
const style = { ...top, style: 'dropShadow' };
const preset = { name: 'Audit Preset', width: 64, height: 64, pixelAspect: 1, frameRate: 24 };
const queued = async context => {
  await then()(context);
  await call(context, 'renderQueue.add', { output: output(context.session, 'audit.mp4'), format: 'h264' });
};
const folder = 'Audit Folder';

// Runs `steps`, writes `command`'s file, and returns a readable copy of it.
const exported = (steps, command, file) => async context => {
  await play(...steps)(context);
  const path = output(context.session, file);
  await call(context, command, { path });
  return readable(context, path);
};
const fromFile = (setup, check) => on(setup, path => ({ path }), check);
const essential = [...layered, ['essential.addProperty', { ...top, path: 'transform/opacity', name: 'Audit Control' }]];
const template = exported(essential, 'essential.exportTemplate', 'audit.ectemplate');
const picked = [...keyed, ['prop.select', { ...top, path: 'transform/opacity' }]];
const animation = exported(picked, 'anim.savePreset', 'audit.ecpreset');
const shortcuts = exported([], 'shortcuts.export', 'audit-shortcuts.json');
const guides = exported([...layered, ['view.addGuide', {}]], 'view.exportGuides', 'audit-guides.json');

const camera = [comp, ['layer.newCamera', { name: 'Audit Camera' }], chosen];
const light = [comp, ['layer.newLight', { name: 'Audit Light' }], chosen];
const filmed = [comp, ['layer.newCamera', { name: 'Audit Camera' }], ['layer.newLight', { name: 'Audit Light' }], chosen];

export const reviewed = {
  'markers.set': on(marked, { ...top, index: 0, comment: 'Reviewed marker' }, gains('markers.list', 'Reviewed marker', top)),
  'markers.delete': on(marked, { ...top, index: 0 }, loses('markers.list', note, top)),
  'markers.convert': on(marked, { ...top, index: 0 }, gains('markers.list', note)),
  'layer.setMask': on(masked, onMask({ inverted: true })),
  'mask.addVertex': on(masked, onMask({ point: [4, 16] })),
  'mask.convertVertex': on(masked, onMask({ index: 0, smooth: true })),
  'mask.deleteVertices': on(masked, mask => ({ vertices: [vertex(mask)] })),
  'mask.featherPoint.list': on(feathered, onMask({})),
  'mask.moveVertices': on(masked, mask => ({ vertices: [vertex(mask)], delta: [2, 2] })),
  'mask.remove': on(masked, onMask({})),
  'mask.selectVertices': on(masked, mask => ({ vertices: [vertex(mask)] })),
  'mask.setClosed': on(masked, onMask({ closed: false })),
  'mask.setVertex': on(masked, onMask({ index: 0, point: [6, 6] })),
  'mask.featherPoint.add': on(masked, onMask({ segment: 0, t: 0.5, radius: 3 })),
  'mask.featherPoint.set': on(feathered, onMask({ index: 0, radius: 5 })),
  'mask.featherPoint.remove': on(feathered, onMask({ index: 0 })),
  'mask.insertVertex': on(masked, onMask({ segment: 0, t: 0.5 })),
  'mask.setRoundness': on(masked, onMask({ roundness: 4 })),
  'prop.duplicateGroup': on(grouped, onGroup()),
  'prop.removeGroup': on(grouped, onGroup()),
  'prop.renameGroup': on(grouped, onGroup({ name: 'Audit Group' })),
  'prop.moveGroup': on(grouped, onGroup({ index: 1 })),
  'layer.style.remove': on(styled, style),
  'layer.style.toggle': on(styled, style),
  'layer.setParent': on(play(...two), { layers: ['#1'], parent: '#2' }),
  'layer.setTrackMatte': on(play(...two), { layer: '#2', matte: '#1' }),
  'layer.cameraSettings': on(play(...camera), { ...top, name: 'Reviewed Camera' }, gains('comp.info', 'Reviewed Camera')),
  'layer.lightSettings': on(play(...light), { ...top, name: 'Reviewed Light' }, gains('comp.info', 'Reviewed Light')),
  'light.controlWithCamera': on(play(...filmed), {}),
  'comp.savePreset': on(play(comp), preset),
  'comp.deletePreset': on(play(comp, ['comp.savePreset', preset]), { name: preset.name }),
  'renderQueue.setRenderSettings': on(queued, { quality: 'draft' }),
  'renderQueue.setOutputModule': on(queued, { format: 'png' }),
  'project.move': on(then(['project.newFolder', { name: folder }]), { items: ['Audit Comp'], folder }),
  'project.setLabel': on(then(), { items: ['Audit Comp'], label: 2 }),
  'keys.setLabel': on(play(...keyed), { label: 2 }),
  'keys.nudge': on(play(...keyed), { frames: 2 }),
  'command.describe': on(undefined, { command: 'comp.new' }),
  'engine.batch': on(play(comp), { steps: [{ command: 'layer.newSolid', params: { name: 'Audit Batch' } }] },
    gains('comp.info', 'Audit Batch')),
  'essential.setPrimary': on(play(...essential), { comp: 'Audit Comp' }),
  // The template is a binary archive; essential.templateInfo and essential.importTemplate read it back.
  'essential.exportTemplate': on(play(...essential), (_, context) => ({ path: output(context.session, 'audit.ectemplate') })),
  'essential.templateInfo': fromFile(template),
  'essential.importTemplate': fromFile(template),
  'anim.savePreset': writes('audit.ecpreset', undefined, {}, play(...picked)),
  'anim.applyPreset': fromFile(animation),
  'shortcuts.export': writes('audit-shortcuts.json', undefined),
  'shortcuts.import': fromFile(shortcuts),
  'view.exportGuides': writes('audit-guides.json', undefined, {}, then(['view.addGuide', {}])),
  'view.importGuides': fromFile(guides),
};
