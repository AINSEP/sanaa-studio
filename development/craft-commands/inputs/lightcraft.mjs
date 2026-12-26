import { mustCall, parse, tool } from '../attempt.mjs';
import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, output, png } from './common.mjs';

export const media = ['pattern.png'];
const source = ({ session }) => session.paths.input['pattern.png'];
async function setup(context) {
  const { session, trace } = context;
  const result = await trace.invoke(session, tool('import', { paths: [source(context)], mode: 'add' }), 'setup');
  const id = !result.reason && parse(result.text).imported?.[0];
  if (!Number.isInteger(id)) throw new Error(result.reason ?? 'The photo setup did not return its ID.');
  await call(context, 'library.select', { ids: [id], active: id });
  return id;
}
const withPhoto = params => ({ setup, params });
const update = { values: { 'light.exposure': 1 } };
const changed = async context => {
  const id = await setup(context);
  await call(context, 'develop.set', update);
  return id;
};
const album = async context => {
  const photo = await setup(context);
  const result = await call(context, 'album.create', { name: 'Sample Album', addSelected: true });
  return { photo, id: result.id };
};
const inspect = inspectCommand('develop.get', context => ({ id: context.setup }));
const exportPhoto = context => ({ path: output(context.session, 'photo.png'), ids: [context.setup], format: 'png', longEdge: 32 });

export function controls(path) {
  return {
    wrongType: { ...wrongType('photo.rate', { rating: 3 }), setup,
      bad: session => session.command('photo.rate', { rating: 'three' }) },
    outside: outsideFile({ command: 'app.export', setup, args: exportPhoto }, path + '.png'),
  };
}

const reads = inputs(`
  activity.list album.ruleFields albums.list develop.controls develop.get history.list keyword.list library.folders library.info
  library.memory library.missing photo.allMetadata photo.inspect photo.renameTokens presets.list profiles.list
`);

export const commands = {
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  'library.import': { params: context => ({ paths: [source(context)], mode: 'add' }) },
  'library.importPreview': { params: context => ({ paths: [source(context)] }) },
  'library.filter': withPhoto({ rating: 0, ratingOp: 'exactly' }),
  'library.refresh': withPhoto({}),
  'library.selectAll': withPhoto({}),
  'library.selectNone': withPhoto({}),
  'library.select': { setup, params: ({ setup: id }) => ({ ids: [id], active: id }) },
  'library.groups': withPhoto({ by: 'day' }),
  'library.clearFilter': withPhoto({}),
  'app.export': { setup, params: exportPhoto, files: file('photo.png', png) },
  'photo.flag': withPhoto({ flag: 'pick', advance: false }),
  'photo.label': withPhoto({ label: 'blue', advance: false }),
  'photo.pick': withPhoto({ advance: false }),
  'photo.rate': withPhoto({ rating: 3, advance: false }),
  'photo.rotateLeft': withPhoto({}),
  'photo.rotateRight': withPhoto({}),
  'photo.flipHorizontal': withPhoto({}),
  'photo.flipVertical': withPhoto({}),
  'photo.virtualCopy': withPhoto({ name: 'Blue Proof' }),
  'photo.renamePreview': withPhoto({ template: 'Proof-{seq:3}' }),
  'photo.setMeta': { ...withPhoto({ title: 'Sample Chart', keywords: ['sample'] }),
    inspection: inspectCommand('photo.inspect', context => ({ id: context.setup })),
    compare: context => contains(context, 'Sample Chart') },
  'photo.setGps': withPhoto({ lat: 0.5, lon: -0.5 }),
  'develop.set': { ...withPhoto(update), inspection: inspect, compare: ({ before, after }) => {
    // A control named `light.exposure` reads back nested under `light`.
    const a = before?.light?.exposure;
    const b = after?.light?.exposure;
    return { ok: b === 1 && a !== b, before: a, after: b, expected: 1 };
  } },
  'develop.adjust': withPhoto({ control: 'light.contrast', delta: 12 }),
  'develop.auto': withPhoto({}),
  'develop.reset': { setup: changed },
  'develop.resetControl': { setup: changed, params: { control: 'light.exposure' } },
  'develop.resetSection': { setup: changed, params: { section: 'light' } },
  'develop.wb': withPhoto({ mode: 'daylight' }),
  'develop.wbPick': withPhoto({ x: 0.5, y: 0.5 }),
  'crop.set': withPhoto({ rect: [0.1, 0.1, 0.9, 0.9], angle: 0 }),
  'crop.box': withPhoto({ from: [0.1, 0.2], to: [0.8, 0.8] }),
  'crop.aspect': withPhoto({ aspect: '1x1' }),
  'crop.straighten': withPhoto({ angle: 4 }),
  'album.create': withPhoto({ name: 'Sample Album', addSelected: true }),
  'album.createSmart': withPhoto({ name: 'Rated Samples', rules: { rating: 3, ratingOp: 'atLeast' } }),
  'album.rename': { setup: album, params: context => ({ id: context.setup.id, name: 'Renamed Album' }) },
  'album.delete': { setup: album, params: context => ({ id: context.setup.id }) },
  'album.removePhotos': { setup: album, params: context => ({ id: context.setup.id, ids: [context.setup.photo] }) },
  'album.setCover': { setup: album, params: context => ({ id: context.setup.id, photo: context.setup.photo }) },
};

export const studio = {
  namespace: 'light', source: 'pattern.png', options: { format: 'png' },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.png',
  open: async (context, path) => { await mustCall(context, 'import', { paths: [path], mode: 'add' }); },
  cases: {
    'app.export': { tool: 'light.run_command', input: {
      format: 'png', steps: [{ command: 'photo.inspect', params: {} }],
    } },
    'develop.set': { params: update },
    ...Object.fromEntries([
      'develop.adjust', 'develop.auto', 'develop.get', 'develop.wb', 'photo.inspect', 'photo.rate', 'photo.label', 'photo.flag',
      'photo.rotateRight', 'photo.flipHorizontal', 'photo.flipVertical', 'photo.setMeta', 'crop.set', 'crop.aspect',
      'crop.straighten', 'history.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspectCommand('photo.inspect');

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup };

// A virtual copy shares the file: `photo.duplicate` would write beside the original, which is read-only here.
const twoPhotos = async (context, photo) => {
  const { ids } = await call(context, 'photo.virtualCopy', {});
  await call(context, 'library.selectAll');
  return [photo, ...ids];
};
const custom = ['print.set', { layout: { style: 'customPackage' } }];

/** What a refused generated command is given to work on. */
export const states = [
  { when: /no mask selected/u, steps: [['mask.add', { kind: 'radial', center: [0.5, 0.5], rx: 0.2, ry: 0.2 }]] },
  // These three kinds of item have string identifiers, which the new item's reply gives.
  { when: /(?:develop\.profile|preset\.\w+)`?: missing id/u, steps: [['preset.create', { name: 'Generated' }]] },
  { when: /a template id from/u, steps: [['slideshow.templates.save', { name: 'Generated' }]] },
  { when: /no stacked photo/u, steps: async (context, photo) => {
    await call(context, 'stack.group', { ids: await twoPhotos(context, photo) });
  } },
  { when: /fewer than 2 photos/u, steps: async (context, photo) => { await twoPhotos(context, photo); } },
  { when: /cells exist only|no cell/u, steps: [custom, ['print.cell.add', { width: 2, height: 2 }]] },
  { when: /no such version/u, steps: [['version.create', { name: 'Generated' }]] },
  { when: /no keyword/u, steps: [['keyword.create', { name: 'Generated' }]] },
  { when: /no saved location/u, steps: [['map.location.add', { name: 'Generated', lat: 10, lon: 10 }]] },
  { when: /no spot selected/u, steps: [['spot.add', { mode: 'heal', points: [[0.5, 0.5]] }]] },
  { when: /no curve preset|point curve is linear|no curve presets/u, steps: [
    ['curve.applyPreset', { name: 'Medium Contrast' }], ['curve.savePreset', { name: 'Generated' }]] },
  { when: /no filter preset/u, steps: [['library.filter', { rating: 1 }], ['filter.savePreset', { name: 'Generated' }]] },
  { when: /no keyword set/u, steps: [['keyword.saveSet', { name: 'Generated', keywords: ['Sample'] }]] },
  { when: /no metadata preset/u,
    steps: [['metadata.savePreset', { name: 'Generated', fields: { creator: 'Sample' } }]] },
  { when: /no print template folder/u,
    steps: [['print.template.folder.create', { name: 'Generated' }]] },
  { when: /no print template/u, steps: [['print.template.save', { name: 'Generated' }]] },
  { when: /no user export preset|no previous export/u,
    steps: [['export.savePreset', { name: 'Generated', params: { format: 'png' } }]] },
  { when: /no settings copied/u, steps: [['develop.copy', {}]] },
  { when: /no such eye/u, steps: [['redeye.add', { center: [0.5, 0.5], rx: 0.05, ry: 0.05 }]] },
  { when: /not a smart album/u, steps: [['album.createSmart', { name: 'Generated', rules: { rating: 1 } }]] },
  { when: /nothing to redo/u, steps: [['develop.set', { control: 'light.exposure', value: 0.5 }], ['edit.undo', {}]] },
  { when: /no such album/u, steps: [['album.create', { name: 'Generated', addSelected: true }]] },
];
