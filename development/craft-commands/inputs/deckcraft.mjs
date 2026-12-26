import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, output, pdf, play, readable } from './common.mjs';

const deck = { blank: true, size: [240, 160] };
const slide = { layout: 'blank', title: 'Audit slide' };
const shape = { preset: 'rect', rect: [20, 24, 70, 48], text: 'Sample' };
const setup = play(['file.new', deck], ['slide.new', slide]);
const addShape = play(['file.new', deck], ['slide.new', slide], ['shape.insert', shape]);
const two = play(['file.new', deck], ['slide.new', slide], ['slide.new', { layout: 'blank', title: 'Second slide' }]);
const inspect = inspectCommand('document.inspect');
const native = 'application/vnd.storyteller.deckcraft+zip';
const save = context => ({ path: output(context.session, 'audit.deckcraft'), format: 'deckcraft' });
const saved = { setup: addShape, params: save, files: file('audit.deckcraft', native) };
const onSlide = params => ({ setup, params });
const onShape = params => ({ setup: addShape, params });
const onTwo = params => ({ setup: two, params });
const withDeck = ids => Object.fromEntries(Object.entries(inputs(ids)).map(([id, spec]) => [id, { ...spec, setup }]));

export function controls(path) {
  return {
    // DeckCraft reads an input of the wrong type as absent, so the control needs a command which insists on it.
    wrongType: { ...wrongType('animation.add', { effect: 'fade' }), setup: addShape,
      bad: session => session.command('animation.add', { effect: 5 }) },
    outside: outsideFile({ command: 'file.saveAs', setup, args: save }, path + '.deckcraft'),
  };
}

export const commands = {
  ...withDeck(`
    animation.list comment.list document.inspect file.info file.recovery.list file.templates guide.list shape.presets
    slide.inspect transition.list edit.deselect
  `),
  'file.new': { params: deck },
  ...Object.fromEntries(Object.entries({ 'insert.audio': 'rag.ogg', 'insert.picture': 'pattern.png',
    'insert.video': 'clip.mp4' }).map(([id, name]) => [id,
    { setup, params: ({ session }) => ({ path: session.paths.input[name] }) }])),
  'file.open': { setup: async context => {
    await addShape(context);
    const { path } = await call(context, 'file.saveAs', save(context));
    return readable(context, path ?? save(context).path);
  }, params: ({ setup: path }) => ({ path }) },
  'file.properties': onSlide({ title: 'Sample deck', subject: 'Shape placement', keywords: 'sample' }),
  'file.save': saved,
  'file.saveAs': saved,
  'file.export': {
    setup: addShape, params: context => ({ path: output(context.session, 'audit.pdf'), format: 'pdf' }),
    files: file('audit.pdf', pdf),
  },
  'file.render': { setup: addShape, params: { slide: 0 } },
  'slide.new': { ...onSlide(slide), inspection: inspect, compare: ({ before, after }) => ({
    ok: Array.isArray(before?.slides) && after?.slides?.length === before.slides.length + 1,
    before: before?.slides?.length, after: after?.slides?.length, expectedIncrease: 1,
  }) },
  'slide.delete': onTwo({ index: 1 }),
  'slide.duplicate': onSlide({ index: 0 }),
  'slide.first': onTwo({}),
  'slide.last': onTwo({}),
  'slide.previous': onTwo({}),
  'slide.next': { setup: async context => { await two(context); await call(context, 'slide.first'); } },
  'slide.go': onTwo({ index: 0 }),
  'slide.hide': onTwo({ index: 1, hidden: true }),
  'slide.move': onTwo({ from: 1, to: 0 }),
  'slide.notes': onSlide({ text: 'Presenter note' }),
  // No inspection shows a slide's name, so the check is the undo entry the engine records.
  'slide.rename': { ...onSlide({ name: 'Renamed slide' }), inspection: inspect, compare: context => contains(context, 'Rename Slide') },
  'slide.selectRange': onTwo({ from: 0, to: 1 }),
  'slide.selectSlides': onTwo({ indices: [0, 1] }),
  'shape.insert': { ...onSlide(shape), inspection: inspectCommand('slide.inspect'), compare: context => contains(context, 'Sample') },
  'shape.move': onShape({ dx: 5, dy: 10 }),
  'shape.rename': onShape({ name: 'Audit Shape' }),
  'edit.copy': onShape({}),
  'edit.cut': onShape({}),
  'edit.delete': onShape({}),
  'edit.duplicate': onShape({}),
  'edit.paste': onSlide({ text: 'Pasted sample' }),
  'edit.pasteText': onSlide({ text: 'Plain sample' }),
  'edit.selectAll': onShape({}),
  'edit.undo': onShape({}),
  'edit.redo': { setup: async context => { await addShape(context); await call(context, 'edit.undo'); } },
};

export const studio = {
  namespace: 'deck',
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.deckcraft',
  open: (context, path) => call(context, 'file.open', { path }).then(() => undefined),
  cases: {
    'file.export': { tool: 'deck.export', input: { format: 'pdf' } },
    ...Object.fromEntries([
      'document.inspect', 'file.info', 'file.properties', 'slide.inspect', 'slide.rename', 'slide.notes',
      'slide.duplicate', 'shape.insert', 'shape.presets', 'animation.list', 'transition.list', 'guide.list',
      'edit.pasteText', 'slide.selectSlides',
    ].map(id => [id, commands[id]])),
  },
  sourceDocument: { sourceRecipe: addShape, save: context => ({
    command: 'file.saveAs', params: save(context), file: 'audit.deckcraft',
  }), mime: native },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: addShape };
export const media = ['clip.mp4', 'pattern.png', 'rag.ogg'];

const bullets = ['One', 'Two', '\tThree'];

/** What a refused generated command is given to work on. */
export const states = [
  { when: /no audio or video/u, steps: async context => {
    await call(context, 'insert.video', { path: context.session.paths.input['clip.mp4'] });
  } },
  { when: /select a picture/u, steps: async context => {
    await call(context, 'insert.picture', { path: context.session.paths.input['pattern.png'] });
  } },
  { when: /not part of a photo album/u, steps: async context => {
    await call(context, 'insert.photoAlbum', { pictures: [{ path: context.session.paths.input['pattern.png'] }] });
  } },
  { when: /nothing to regroup/u, steps: [['shape.insert', { ...shape, rect: [120, 24, 70, 48] }],
    ['edit.selectAll', {}], ['arrange.group', {}], ['arrange.ungroup', {}]] },
  { when: /Animation Painter/u, steps: [['animation.add', { effect: 'fade' }], ['animation.painter', {}]] },
  { when: /Format Painter/u, steps: [['format.painter', {}]] },
  { when: /no more comments/u, steps: [['comment.add', { text: 'First note' }], ['comment.add', { text: 'Second note' }]] },
  { when: /open View . Handout M/u, steps: [['view.handoutMaster', {}]] },
  { when: /open View . Notes Maste/u, steps: [['view.notesMaster', {}]] },
  { when: /layout in Slide Master/u, steps: [['view.slideMaster', { layout: 1 }]] },
  { when: /Slide Master view/u, steps: [['view.slideMaster', {}]] },
  { when: /not a table/u, steps: [['insert.table', { rows: 3, cols: 3, rect: [10, 10, 200, 120] }]] },
  { when: /no text insertion point|insertion point in text/u, steps: [['insert.textBox', { rect: [10, 90, 180, 40], text: 'Sample words' }],
    ['text.edit', { end: true }]] },
  { when: /select a Diagram graphic/u, steps: [['insert.smartArt', { kind: 'process', items: bullets }]] },
  { when: /not a chart/u, steps: [['insert.chart', {}]] },
  { when: /no such section/u, steps: [['section.add', { name: 'Generated', at: 0 }]] },
  { when: /no (?:such )?animation/u, steps: [['animation.add', { effect: 'fade' }]] },
  { when: /no comments|no such comment/u, steps: [['comment.add', { text: 'Sample note' }]] },
  { when: /no such guide/u, steps: [['guide.add', { vertical: true, pos: 40 }]] },
  { when: /select two or more objects/u, steps: [['shape.insert', { ...shape, rect: [120, 24, 70, 48] }], ['edit.selectAll', {}]] },
  { when: /not comparing/u, steps: async context => {
    const written = output(context.session, 'original.deckcraft');
    await call(context, 'file.saveAs', { path: written, format: 'deckcraft' });
    await call(context, 'slide.new', slide);
    await call(context, 'review.compare', { path: await readable(context, written) });
  } },
];
