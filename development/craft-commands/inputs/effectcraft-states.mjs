// What a refused generated EffectCraft command is given to work on. The first matching message wins.
import { call } from './common.mjs';

const top = { layer: '#1' };
const chosen = ['layer.select', { layers: ['#1'] }];
const keyAt = (time, value, path = 'transform/opacity') => ['prop.addKey', { ...top, path, time, value }];
const allKeys = ['keys.selectAll', { layers: ['#1'] }];
const applied = effect => [chosen, ['effect.apply', { effect }]];
const solid = name => ['layer.newSolid', { name, width: 32, height: 32 }];
const solids = [solid('Generated'), solid('Second'), solid('Third'), ['edit.selectAll', {}]];
const shape = ['layer.newShape', { kind: 'rect', stroke: '#e3a545', strokeWidth: 2 }];
const text = [['layer.newText', { text: 'Sample' }], chosen,
  ['layer.addTextAnimator', { layer: '#1', properties: ['opacity'] }]];
const mask = ['mask.new', { ...top, vertices: [[4, 4], [40, 4], [40, 40], [4, 40]], closed: true }];
const opacity = ['essential.addProperty', { ...top, path: 'transform/opacity', name: 'Generated' }];
const pin = x => ['puppet.addPin', { ...top, position: [x, x] }];
const keys = [keyAt(0, 40), keyAt(0.25, 70), keyAt(0.5, 100), allKeys];

const to = (when, ...steps) => ({ when, steps });
// Use the created mask's identifier in the regenerated request, even after selecting its layer.
const masked = async context => {
  const made = await call(context, ...mask);
  await call(context, ...chosen);
  return { layer: top.layer, mask: made.mask ?? made.id };
};
const selectedVertex = async context => {
  const target = await masked(context);
  await call(context, 'mask.selectVertices', { vertices: [{ ...target, index: 0 }] });
  return target;
};

/** Every state. `render` makes the render queue's input, `project` the path of a saved project. */
export function statesFor({ render, project }) {
  return [
    ...keyStates(),
    ...layerStates(),
    ...effectStates(),
    // Without an output path the engine would render into the home folder, and refuses.
    { when: /render queue is empty/u, steps: async context => { await call(context, 'renderQueue.add', render(context)); } },
    { when: /project has no file|has not been saved/u,
      steps: async context => { await call(context, 'file.save', { path: project(context) }); } },
    { when: /open footage in the Footage panel/u, steps: async context => {
      const { items } = await call(context, 'file.import', { paths: [context.session.paths.input['pattern.mp4']] });
      await call(context, 'footage.open', { item: items[0] });
    } },
    to(/no template/u, ['renderQueue.saveTemplate', { kind: 'renderSettings', name: 'Generated', from: 'Best Settings' }]),
    to(/no guide 0|no guides/u, ['view.addGuide', { position: 10 }], ['view.addGuide', { position: 20 }]),
    to(/take a snapshot first/u, ['view.takeSnapshot', {}]),
    to(/no markers/u, ['comp.addMarker', { time: 0.1 }], ['layer.addMarker', { ...top, time: 0.1 }]),
  ];
}

function keyStates() {
  const scale = [keyAt(0, [50, 50], 'transform/scale'), keyAt(0.5, [100, 100], 'transform/scale'), allKeys];
  return [
    to(/two Scale keyframes/u, ...scale),
    to(/no keyframes (?:have been copied|on the clipboard)/u, ...keys, ['keys.copy', {}]),
    to(/select keyframes first|select a keyframe first|at least 3 keyframes|no keyframes|Mask Path keyframes/u, ...keys),
    to(/no current track/u, chosen, ['track.motion', top]),
  ];
}

function layerStates() {
  return [
    { when: /have no masks|no such mask|no masks|no mask:/u, steps: masked },
    { when: /select mask vertices|select one mask vertex/u, steps: selectedVertex },
    to(/select a text layer|edit text or select|not a text layer|text animator/u, ...text),
    to(/layer has no stroke/u, shape, chosen),
    to(/not a shape layer|select a shape layer|nothing to convert/u, shape, chosen),
    to(/no active camera layer|no camera layer|has no camera|select a camera layer/u, ['layer.newCamera', {}]),
    to(/select a light layer/u, ['layer.newLight', {}]),
    to(/no environment light/u, ['layer.newLight', { kind: 'Environment' }]),
    to(/select a 3D layer/u, ['layer.newPrimitive', { kind: 'cube' }]),
    to(/select at least two unlocked layers|select two or more layers|three or more layers/u, ...solids),
    to(/not a pre-?comp|not a precomp/u, ['layer.precompose', { layers: ['#1'], name: 'Nested' }], chosen),
    to(/no layer styles/u, chosen, ['layer.style.add', { style: 'dropShadow' }], chosen),
    to(/copy some text first|clipboard is empty|nothing to paste/u, chosen, ['edit.copy', {}]),
    to(/nothing to redo/u, solid('Generated'), ['edit.undo', {}]),
    to(/no puppet pin/u, pin(20), pin(32)),
  ];
}

function effectStates() {
  const named = (when, effect) => to(when, ...applied(effect));
  return [
    named(/no 3D Camera Tracker/u, '3D Camera Tracker'),
    named(/not a Tint effect/u, 'Tint'),
    named(/not a Cryptomatte/u, 'Cryptomatte'),
    named(/no Liquify effect/u, 'Liquify'),
    named(/no Warp Stabilizer/u, 'Warp Stabilizer'),
    to(/no effects on the clipboard/u, ...applied('Gaussian Blur'), ['effect.copy', top]),
    named(/no such effect|no effect applied yet|no effect selected/u, 'Gaussian Blur'),
    to(/no control named|add properties to Essential Graphics/u, opacity),
    to(/no Roto Brush/u, chosen, ['roto.stroke', { ...top, kind: 'fg', points: [[10, 10], [30, 30]] }]),
    to(/no Object Matte effect/u, chosen, ['objectMatte.apply', { ...top, point: [32, 32] }]),
  ];
}
