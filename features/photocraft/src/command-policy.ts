/** Whether Sanaa lets agents run one PhotoCraft command, and why not when it does not. */
export type Classification = { allowed: true } | { allowed: false; reason: string };

type Rule = readonly [pattern: RegExp, reason: string];

const documents = 'Creates, switches or reorders documents; Sanaa exports only the source document.';
const desktop = 'Desktop interface state with no effect on the exported image.';
const libraries = 'Changes app libraries or defaults that outlive the edit.';

/**
 * Sanaa's block-list, applied on top of PhotoCraft's own automation guard. The first matching rule wins. Anything that
 * touches files, preferences, presets, the clipboard, plug-ins, actions, other documents, the automation session or the
 * desktop interface is blocked, even when PhotoCraft would allow it in headless mode.
 */
const blocked: readonly Rule[] = [
  [/^file\./, 'Opens, saves, prints, exports or closes files and documents; Sanaa stages the only file.'],
  [/^(prefs|edit\.preferences)\./, 'Reads or changes app preferences.'],
  [/(^|\.)presets\./, 'Loads, saves, imports, exports or migrates preset libraries.'],
  [/^actions\./, 'Records or plays actions.'],
  [/^plugin\./, 'Loads or runs plug-ins.'],
  [/^(file\.scripts|file\.automate)\./, 'Runs scripts or automation.'],
  [/^edit\.(cut|copy|copyMerged|paste|pasteSpecial\..+|purge\..+)$/, 'Uses the system clipboard or app memory.'],
  [/^(layer\.copyCSS|filter\.vanishingPoint)$/, 'Reads or writes the system clipboard.'],
  [/^(swatches|pattern)\./, 'Changes swatch or pattern libraries.'],
  [/^layer\.(exportAs|quickExportAsPng)$/, 'Exports files.'],
  [/^(variables|image\.variables)\.|^image\.applyDataSet$/, 'Data-driven variables read outside data sets.'],
  [/^(layer\.videoLayers|timeline)\.|^layer\.rasterize\.video$/, 'Video layers and timelines; Sanaa exports one still image.'],
  [/^layer\.(smartObjects|smartFilter)\.|^(filter\.convertForSmartFilters|layer\.rasterize\.smartObject)$/, 'Smart objects can embed or link outside files.'],
  [/^measurementLog\.|^image\.analysis\.recordMeasurements$/, 'Writes the Measurement Log.'],
  [/^(jobs|session|command)\./, 'Controls the automation session itself.'],
  [/^document\.(activate|move|presets|recent)/, documents],
  [/^(image\.duplicate|history\.newDocument|layer\.copyToDocument|image\.calculations|channel\.split|channel\.merge)$/, documents],
  [/^(view|move)\./, desktop],
  [/^edit\.(keyboardShortcuts|menus|customizeSaveFormats|toolbar|colorSettings)$/, desktop],
  [/^layer\.(layerContentOptions|setExpanded|setEffectsExpanded|toggleMaskOverlay)$|^select\.(isolateLayers|findLayers)$/, desktop],
  [/^tools\.(increase|decrease|previous|next|first|last|rotate)/, 'Keyboard shortcuts for the interactive brush; use tools.setBrush.'],
  [/^(edit\.definePattern|edit\.defineBrushPreset|edit\.defineCustomShape|brush\.defineFromSelection|layer\.layerStyle\.makeDefault)$/, libraries],
  [/^layer\.layerStyle\.contours\.|^type\.font\.|^type\.(saveDefaultTypeStyles|loadDefaultTypeStyles)$/, libraries],
  [/^(slice\.|layer\.newLayerBasedSlice$)/, 'Web slices carry links and export settings.'],
];

/** Families reviewed as in-document edits: they change only the open document's pixels, layers, channels, paths or text. */
const reviewed: readonly RegExp[] = [
  /^image\.(adjustments|imageRotation|mode|analysis|rotation)\./,
  /^image\.(applyImage|crop|imageSize|canvasSize|trim|revealAll|autoTone|autoContrast|autoColor|perspectiveCrop|trap|detectFaces)$/,
  /^(filter|layer|select|paint|type|path|shape|channel|history|gradient\.fill|layerComp|count|notes|cloneSource|brush\.mixer)\./,
  /^edit\.(undo|redo|fill\w*|clear|stroke|transform(\..+)?|fade|contentAware\w*|deleteAndFillSelection|toggleLastState)$/,
  /^edit\.(puppetWarp|perspectiveWarp|autoAlignLayers|autoBlendLayers|checkSpelling|findAndReplaceText)$/,
  /^edit\.(assignProfile|convertToProfile|profileInfo)$/,
  /^brush\.(get|texturePattern)$/,
  /^tools\.(setColors|swapColors|defaultColors|setBrush)$/,
  /^document\.(inspect|pixel|sampleColor)$/,
];

/**
 * Classify one PhotoCraft command ID. Blocked rules win over reviewed families; an ID in neither list is blocked as
 * "unreviewed", so a new engine command stays off until someone looks at it.
 */
export function classifyCommand(id: string): Classification {
  const rule = blocked.find(([pattern]) => pattern.test(id));
  if (rule) return { allowed: false, reason: rule[1] };
  if (reviewed.some(pattern => pattern.test(id))) return { allowed: true };
  return { allowed: false, reason: 'unreviewed' };
}
