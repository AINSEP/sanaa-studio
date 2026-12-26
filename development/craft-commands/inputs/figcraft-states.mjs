// What a refused generated FigCraft command is given to work on. The first state which matches the engine's
// message is applied to the ordinary document; the identifiers it returns replace the ordinary ones.
import { pixel } from '../values.mjs';
import { call, output } from './common.mjs';

const uiKit = 'figcraft-ui-kit';

/** A frame, component or other layer made by one command, under the names a generated input may ask for. */
const make = async (context, command, params) => (await call(context, command, params)).id;

async function component(context) {
  const id = await make(context, 'component.create', {});
  return { id, component: id };
}

async function instance(context) {
  const main = await make(context, 'component.create', {});
  const id = await make(context, 'instance.create', { component: main, x: 160, y: 120 });
  await call(context, 'select.set', { ids: [id] });
  return { id, component: main };
}

// Named "Generated", which is what a generated input puts in every field that names one of these.
async function variables(context) {
  const collection = await make(context, 'variable.createCollection', { name: 'Generated' });
  await call(context, 'variable.addMode', { collection, name: 'Generated' });
  const id = await make(context, 'variable.create', { collection, name: 'Generated', type: 'number', value: 4 });
  return { id, collection, variable: id };
}

async function versions(context) {
  await call(context, 'file.saveVersion', { name: 'Generated' });
  await call(context, 'shape.ellipse', { x: 90, y: 12, width: 20, height: 20 });
  const listed = await call(context, 'version.list');
  return { id: listed[0].id };
}

async function library(context) {
  await call(context, 'library.add', { path: 'builtin:ui-kit' });
  return { id: uiKit, library: uiKit };
}

async function textLayer(context) {
  return { id: await make(context, 'text.create', { text: 'Sample text', x: 20, y: 90 }) };
}

async function editedText(context) {
  const { id } = await textLayer(context);
  await call(context, 'text.edit.begin', { id });
  return { id };
}

const saved = context => call(context, 'file.saveAs', { path: output(context.session, 'state.figcraft') });
const frame = ['frame.create', { x: 120, y: 120, width: 200, height: 160, name: 'Sample Frame' }];

const state = (when, ...steps) => ({ when, steps: typeof steps[0] === 'function' ? steps[0] : steps });

export const states = [
  state(/this is for boards/u, ['file.newBoard', {}], ['board.sticky', { x: 40, y: 40, text: 'Sample' }]),
  state(/not in vector edit mode/u, ['vector.edit.begin', {}], ['vector.edit.selectAll', {}]),
  state(/no such collection|no such variable|no variable|no local variable/iu, variables),
  state(/no comment/u, ['comment.add', { x: 20, y: 20, text: 'Sample' }]),
  state(/no enabled library|no library is enabled|name an enabled team library/u, library),
  state(/no such style|no style/u, ['style.create', { type: 'paint', name: 'Generated' }]),
  state(/no version/u, versions),
  state(/pass the branch `id`|no branch/u, ['branch.create', { name: 'Generated' }]),
  state(/`component` must|select an instance|not an instance|is not an instance/u, instance),
  state(/not a component|select (?:a )?component|isn't a component|nothing to publish/u, component),
  state(/the clipboard is empty/u, ['edit.copy', {}]),
  state(/no copied fill or stroke/u, ['fill.copy', {}], ['stroke.add', {}], ['stroke.copy', {}]),
  state(/no copied effect/u, ['effect.add', {}], ['effect.copy', {}]),
  state(/no copied properties/u, ['edit.copyProperties', {}]),
  state(/no image fill|no image paint/u, ['image.place', { data: pixel, x: 100, y: 20, width: 40, height: 40 }]),
  state(/not editing text|no text is being edited/u, editedText),
  state(/is not (?:a )?text/u, textLayer),
  state(/no frame to present|no visible frames|a flow starts at a top-level frame/u, frame),
  state(/no flow starts/u, frame, ['proto.flow.add', {}]),
  state(/no annotation|has no annotations|an annotation needs/u, ['annotation.add', { label: 'Sample' }]),
  state(/no dev resource|has no dev resources/u, ['devResource.add', { url: 'https://example.com' }]),
  state(/no category/u, ['annotation.addCategory', { name: 'Sample' }]),
  state(/no measurement starts/u, ['devMode.addMeasurement', { side: 'top' }]),
  state(/no such guide|no guide is selected/u, ['guide.add', { vertical: true, offset: 10 }]),
  state(/no effect at index/u, ['effect.add', {}]),
  state(/no stroke at index/u, ['stroke.add', {}]),
  state(/select a vector/u, ['vector.create', { path: 'M0 0 L20 0 L20 20 Z M40 40 L60 40 L60 60 Z' }]),
  state(/no layer on this page is locked/u, ['object.toggleLock', {}]),
  state(/no closed tab/u, ['file.new', { name: 'Closed' }], ['file.close', { force: true }]),
  state(/the file was never saved|unsaved changes/u, saved),
  state(/no export settings/u, ['export.add', {}]),
  state(/the page has no animation/u, ['motion.keyframe', { ids: [2], property: 'Opacity', time: 0, value: { Scalar: 0.5 } }]),
];
