// Reviewed VectorCraft inputs for commands which need something saved, selected or made before they can run.
import { call, gains, loses, on, output, play, readable, writes } from './common.mjs';

const name = 'Audit Entry';
const renamed = 'Audit Renamed';
const second = 'Audit Second';
const shapes = [
  ['shape.rectangle', { x: 4, y: 4, width: 16, height: 16 }], ['shape.ellipse', { x: 12, y: 8, width: 16, height: 16 }],
  ['select.all', {}],
];
const then = (...steps) => play(...shapes, ...steps);
// Runs `steps`, writes `command`'s file, runs `after`, and returns a readable copy of the file.
const exported = (steps, command, file, after = []) => async context => {
  await play(...steps)(context);
  const path = output(context.session, file);
  await call(context, command, { path });
  await play(...after)(context);
  return readable(context, path);
};
const fromFile = (setup, check) => on(setup, path => ({ path }), check);

// One kind of saved preset: its export, delete and import round trip.
const presets = (kind, file, list = kind + '.list') => {
  const check = change => change(list, name);
  const save = [kind + '.save', { name }];
  const drop = [kind + '.delete', { name }];
  return {
    [kind + '.delete']: on(play(save), { name }, check(loses)),
    [kind + '.export']: writes(file, name, {}, play(save)),
    [kind + '.import']: fromFile(exported([save], kind + '.export', file, [drop]), check(gains)),
  };
};

const gradient = [...shapes, ['paint.editGradient', { kind: 'linear' }]];
const keptGradient = [...gradient, ['gradient.presets.save', { name }]];
const theme = ['colorTheme.save', { name, colors: ['#3159a2', '#f0b429'] }];
const view = ['view.saved.new', { name, center: [16, 16], zoom: 2 }];
const selection = [...shapes, ['select.save', { name }]];
const batch = ['document.exportPresets.save', { name, settings: { formats: [{ format: 'svg' }] } }];
const drop = ['document.exportPresets.delete', { name }];
const widths = [...shapes, ['stroke.widthProfile.set', { points: [[0, 1, 1], [0.5, 3, 3], [1, 1, 1]] }]];
const profile = [...widths, ['stroke.widthProfile.add', { name }]];
const swatches = [['swatch.new', { name, color: '#3159a2' }], ['swatch.new', { name: second, color: '#f0b429' }]];
const styles = then(['graphicStyle.new', { name }], ['graphicStyle.new', { name: second }]);
const filter = '<filter id="AuditBlur"><feGaussianBlur stdDeviation="2"/></filter>';
const filtered = then(['svgFilter.define', { xml: filter }]);
const library = ['library.create', { name }];
const compound = then(['object.compoundShape.make', {}]);
// The mode is set on a compound shape's members, so their identifiers are kept from before it was made.
const members = async context => {
  const ids = [];
  for (const [command, params] of shapes.slice(0, 2)) ids.push((await call(context, command, params)).id);
  await call(context, 'object.compoundShape.make', { ids });
  return ids;
};
const clip = then(['object.clippingMask.make', {}]);
const intertwined = then(['object.intertwine.make', {}]);
const pointType = [['text.create', { x: 4, y: 24, text: 'Sample' }], ['select.all', {}]];
const areaType = [...pointType, ['type.convertToAreaType', {}]];
const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';

// Use visibility so the same dataset applies to the ordinary drawn shapes.
const variable = 'Show Shape';
const datasets = then(
  ['variable.define', { name: variable, kind: 'visibility' }],
  ['variable.bind', { variable }],
  ['dataset.new', { name, values: { [variable]: true } }],
  ['dataset.new', { name: second, values: { [variable]: false } }],
  ['dataset.select', { name }],
);
const groups = play(library, ['library.createGroup', { name }], ['library.createGroup', { name: second }]);

export const reviewed = {
  'dataset.capture': on(datasets, { name: renamed }, gains('dataset.list', renamed)),
  'dataset.delete': on(datasets, { names: [second] }, loses('dataset.list', second)),
  'dataset.export': writes('audit.csv', '#' + variable, {}, datasets),
  'dataset.import': on(undefined, { csv: '#Show Shape\ntrue\nfalse\n' }, gains('dataset.list', 'Data Set 2')),
  'dataset.next': on(datasets),
  'dataset.prev': on(datasets),
  'dataset.rename': on(datasets, { name: second, newName: renamed }, gains('dataset.list', renamed)),
  'dataset.select': on(datasets, { name: second }),
  'dataset.set': on(datasets, { name: second, newName: renamed, values: { [variable]: true } }, gains('dataset.list', renamed)),
  'dataset.update': on(datasets, { name: second }),
  'variable.rename': on(datasets, { name: variable, newName: renamed }, gains('variable.list', renamed)),
  'library.deleteGroup': on(groups, { group: second }),
  'library.moveGroup': on(groups, { group: second, to: 0 }),
  'library.renameGroup': on(groups, { group: second, name: renamed }, gains('library.get', renamed)),

  ...presets('flattener.presets', 'audit.vcflattener'),
  ...presets('imageTrace.presets', 'audit.vctracepresets', 'imageTrace.presets'),
  ...presets('perspective.presets', 'audit.vcperspective'),
  ...presets('print.presets', 'audit.vcprintpresets'),
  ...presets('pdf.preset', 'audit.vcpdfpresets'),
  'document.exportPresets.delete': on(play(batch), { name }, loses('document.exportPresets.list', name)),
  'document.exportPresets.export': writes('audit.vcexportpresets', name, {}, play(batch)),
  'document.exportPresets.import': fromFile(exported([batch], 'document.exportPresets.export', 'audit.vcexportpresets', [drop]),
    gains('document.exportPresets.list', name)),
  'gradient.presets.save': on(play(...gradient), { name }, gains('gradient.presets.list', name)),
  'gradient.presets.apply': on(play(...keptGradient), { name }),
  'gradient.presets.delete': on(play(...keptGradient), { name }, loses('gradient.presets.list', name)),
  'colorTheme.delete': on(play(theme), { name }, loses('colorTheme.list', name)),
  'colorTheme.addToSwatches': on(play(theme), { name }, gains('swatch.list', name)),
  'view.saved.edit': on(play(view), { name, newName: renamed }, gains('view.saved.list', renamed)),
  'select.recall': on(play(...selection, ['select.none', {}]), { name }),
  'select.editSaved': on(play(...selection), { name, newName: renamed }),
  'select.update': on(play(...selection, ['select.recall', { name }]), {}),
  'stroke.widthProfile.add': on(play(...widths), { name }, gains('stroke.widthProfile.list', name)),
  'stroke.widthProfile.rename': on(play(...profile), { name, to: renamed }, gains('stroke.widthProfile.list', renamed)),
  'stroke.widthProfile.move': on(play(...profile), { name, to: 0 }),
  'stroke.widthProfile.delete': on(play(...profile), { name }, loses('stroke.widthProfile.list', name)),
  'stroke.widthProfile.reset': on(play(...profile), {}, loses('stroke.widthProfile.list', name)),
  'swatch.merge': on(play(...swatches), { names: [name, second] }, loses('swatch.list', second)),
  'swatch.delete': on(play(...swatches), { name: second }, loses('swatch.list', second)),
  'graphicStyle.merge': on(styles, { names: [name, second], name: renamed }, gains('graphicStyle.list', renamed)),
  'svgFilter.define': on(then(), { xml: filter }, gains('svgFilter.list', 'AuditBlur')),
  'svgFilter.apply': on(filtered, { name: 'AuditBlur' }),
  'svgFilter.delete': on(filtered, { name: 'AuditBlur' }),
  'library.setCurrent': on(play(library, ['library.create', { name: second }]), { library: name }),
  'library.import': on(exported([library], 'library.export', 'audit.vclibrary'), path => ({ path, name: renamed }),
    gains('library.list', renamed)),
  'prefs.import': fromFile(exported([], 'prefs.export', 'audit-preferences.json')),
  'prefs.set': on(undefined, { key: 'keyboardIncrement', value: 3 }),
  'tool.select': on(then(), { tool: 'pen' }),
  'color.parse': on(undefined, { text: '#3159a2' }),
  'clipboard.importSvg': on(then(), { svg: icon }),
  'object.compoundShape.setMode': on(members, ids => ({ mode: 'subtract', ids })),
  'object.compoundShape.expand': on(compound, {}),
  'object.compoundShape.release': on(compound, {}),
  'object.clippingMask.editContents': on(clip, {}),
  'object.clippingMask.editMask': on(clip, {}),
  'object.intertwine.make': on(then(), {}),
  'object.intertwine.edit': on(intertwined, {}),
  'object.intertwine.release': on(intertwined, {}),
  'type.convertToAreaType': on(play(...pointType), {}),
  'type.createOutlines': on(play(...pointType), {}),
  'type.dynamicTextPreset': on(play(...pointType), { preset: 'arch' }),
  'type.scaleTextAttributes': on(play(...pointType, ['object.scale', { sx: 150, sy: 150 }]), {}),
  'type.convertToPointType': on(play(...areaType), {}),
  'type.fitHeadline': on(play(...areaType), {}),
  'text.fitHeadline': on(play(...areaType), {}),
  'text.areaOptions': on(play(...areaType), { width: 60 }),
};
