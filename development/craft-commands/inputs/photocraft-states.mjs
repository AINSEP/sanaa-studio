// What a refused generated PhotoCraft command is given to work on. The first matching message wins.
const typed = ['type.create', { x: 4, y: 20, text: 'Sample' }];
const paint = ['edit.fill', { contents: 'color', color: '#3159a2' }];
const deselect = ['select.deselect', {}];
const duplicate = ['layer.duplicate', {}];
const all = ['select.allLayers', {}];
const workPath = [typed, ['type.createWorkPath', {}]];
const savedPath = [...workPath, ['path.rename', { to: 'Generated' }]];
const recorded = [['actions.record', { name: 'Generated' }], ['actions.stop', {}]];
const black = [[0, '#000000'], [1, '#ffffff']];
const triangle = 'M 0 0 L 8 0 L 8 8 Z';

const to = (when, ...steps) => ({ when, steps });

/** Every state, with `rect` the part of the picture which gets paint. */
export function statesFor(rect) {
  const selected = ['select.rect', rect];
  const painted = [selected, paint];
  const copied = [...painted, ['edit.copy', {}]];
  const shapeAt = x => ['shape.create', { kind: 'rect', rect: [x, x, 8, 8] }];
  const shapes = [shapeAt(2), shapeAt(12), shapeAt(22), all];
  const two = [...painted, deselect, duplicate, all];
  const smart = [...painted, deselect, ['layer.smartObjects.convertToSmartObject', {}]];
  const filtered = [...smart, ['filter.blur.gaussianBlur', { radius: 1 }]];
  const styled = [...painted, ['layer.layerStyle.dropShadow', { enabled: true }]];
  return [
    ...presetStates(),
    ...documentStates(painted),
    ...layerStates({ painted, two, styled, shapeAt }),
    to(/select a type layer|not a type layer|no type layers/u, typed),
    to(/no default type styles/u, typed, ['type.saveDefaultTypeStyles', {}]),
    to(/Fill Path needs a pixel|Stroke Path needs a pixel/u, ...workPath, ['layer.select', { name: 'Sample Ink' }]),
    to(/no saved path named|no path named|no clipping path/u, ...savedPath),
    to(/no [Ww]ork [Pp]ath/u, ...workPath),
    to(/not a smart object|not a smart layer|no filter mask/u, ...filtered),
    to(/no action named|no actions to save|no Actions library change/u, ...recorded),
    to(/not recording/u, recorded[0]),
    to(/no selection to restore/u, selected, deselect),
    to(/no selection|make a selection|select the area to/u, ...painted),
    to(/clipboard is empty|nothing on the clipboard/u, ...copied),
    to(/no layer comps/u, ['layerComp.new', { name: 'Generated' }]),
    to(/no comp has been applied/u, ['layerComp.new', { name: 'Generated' }], ['layerComp.apply', { comp: 'Generated' }]),
    to(/select a video layer/u, ['layer.videoLayers.newBlankVideoLayer', {}]),
    to(/two or more/u, ...two),
    to(/three or more layers|not a shape layer/u, ...shapes),
    to(/select a path or shape layer|select a shape or type layer/u, shapeAt(2)),
    to(/no style with id/u,
      ['type.characterStyle.new', { name: 'Generated' }], ['type.paragraphStyle.new', { name: 'Generated' }]),
    to(/nothing to fade|no filter applied/u, ...painted, ['filter.blur.gaussianBlur', { radius: 1 }]),
    to(/no transform to repeat/u, ...painted, ['edit.transform', { dx: 2, dy: 2 }]),
    to(/nothing to transform|no content to align|nothing to warp|nothing to scale|nothing to rasterize/u, ...painted),
    to(/layer is empty|Copy CSS needs|no objects were found|no subject found/u, ...painted),
  ];
}

// Library entries under the names a generated input asks for.
function presetStates() {
  const brush = ['brush.presets.save', { name: 'Generated' }];
  const named = name => [['gradient.presets.new', { name, stops: black }],
    ['shape.presets.new', { name, path: triangle }], ['style.presets.new', { name }]];
  return [
    to(/no brush preset group named/u, brush, ['brush.presets.move', { name: 'Generated', group: 'Generated' }]),
    to(/no brush preset named/u, brush),
    to(/not picked from a preset/u, brush, ['brush.presets.setCurrent', { name: 'Generated' }]),
    to(/no preset "name"/u, ...named('name')),
    to(/no library pattern/u, ['edit.definePattern', { name: 'name', rect: [0, 0, 8, 8] }]),
    to(/no gradient preset|no shape "|no style "/u, ...named('Generated')),
    to(/no tool preset/u, ['tool.presets.new', { name: 'Generated', tool: 'crop' }]),
    to(/no user contour/u, ['layer.layerStyle.contours.new', { name: 'Generated', contour: 'Linear' }]),
    to(/no swatch group/u, ['swatches.newGroup', { name: 'Generated' }]),
    to(/no swatch "/u, ['swatches.add', { name: 'Generated', color: '#ff0000' }]),
    to(/[Nn]o such document preset/u,
      ['document.presets.save', { name: 'Generated', settings: { width: 32, height: 24 } }]),
  ];
}

// Things a document only has once something made them.
function documentStates(painted) {
  const mirrored = [['shape.create', { kind: 'rect', rect: [2, 2, 12, 12] }],
    ['paint.symmetryFromPath', { name: 'layer' }]];
  const guide = (orientation, position) => ['view.newGuide', { orientation, position }];
  const sample = x => ['view.colorSamplers.add', { x, y: x }];
  const group = ['count.newGroup', {}];
  return [
    to(/no such count group/u, group, group),
    to(/no snapshot/u, ['history.newSnapshot', { name: 'Generated' }]),
    to(/no such guide|no guides inside/u, guide('horizontal', 4), guide('vertical', 8)),
    to(/no alpha channel/u, ['channel.new', { name: 'Generated' }]),
    to(/no spot channels/u, ['channel.newSpot', { name: 'Generated', fromSelection: false }]),
    to(/no sample point/u, sample(4), sample(8)),
    to(/no timeline/u, ['timeline.create', {}]),
    to(/no notes/u, ['notes.add', { x: 4, y: 4, text: 'Generated' }]),
    to(/Measurement Log is empty/u, ['image.analysis.recordMeasurements', {}]),
    to(/no ruler line/u, ...painted, ['image.analysis.rulerTool', { start: [2, 2], end: [20, 8] }]),
    to(/no user or layer-based slices/u, ['slice.new', { rect: [2, 2, 10, 10] }]),
    to(/no artboards|select an artboard/u, ['layer.new.artboard', { rect: [0, 0, 32, 32] }]),
    to(/no other document is open/u, ['file.new', { width: 8, height: 8 }], ['document.activate', { document: 0 }]),
    to(/needs a CMYK/u, ['image.mode.cmyk', {}]),
    to(/needs a Grayscale/u, ['image.mode.grayscale', {}]),
    to(/needs an Indexed Color/u, ['image.mode.indexedColor', {}]),
    to(/apply to 32-bit/u, ['image.mode.bits32', { flatten: true }]),
    to(/no later state|nothing to redo/u, ...painted, ['edit.undo', {}]),
    to(/no active painting symmetry/u, ...mirrored),
    to(/no last used painting symmetry/u, ...mirrored, ['paint.symmetryDisable', {}]),
  ];
}

// Layers of one kind, or with something on them.
function layerStates({ painted, two, styled, shapeAt }) {
  return [
    to(/no vector mask/u, ['layer.vectorMask.revealAll', {}]),
    to(/no layer mask/u, ['layer.layerMask.revealAll', {}]),
    to(/select a frame/u, ['layer.new.frame', { x: 4, y: 4, width: 24, height: 24 }]),
    to(/no layer groups|not a group|needs a group|select a layer group/u, ['layer.new.group', { name: 'Generated' }]),
    to(/layers are not linked/u, ...two, ['layer.linkLayers', {}]),
    to(/can't move further/u, duplicate, duplicate, ['layer.selectBelow', {}]),
    to(/no layer style has been copied/u, ...styled, ['layer.layerStyle.copyLayerStyle', {}]),
    to(/no layer effects|no layer has effects|no selected layer has layer effects/u, ...styled),
    to(/not a fill layer|no content options|must be a Solid Color Fill/u,
      ['layer.newFillLayer.solidColor', { color: '#3159a2' }]),
    to(/must be a Pattern Fill/u, ...painted, ['layer.newFillLayer.pattern', {}]),
    to(/not a gradient fill layer/u, ['layer.newFillLayer.gradient', { from: '#3159a2', to: '#fcb450' }]),
    to(/must be an adjustment layer|not an adjustment layer/u, ['layer.newAdjustmentLayer.invert', {}]),
    to(/no shape fill copied/u, shapeAt(2), ['path.style.copyFill', {}]),
    to(/no shape attributes have been copied/u, shapeAt(2), ['layer.copyShapeAttributes', {}]),
  ];
}
