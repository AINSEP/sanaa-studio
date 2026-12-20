/** Product limits are read at host startup. Browser contracts use the shipped defaults. */
function budget(name: string, fallback: number) {
  const configured = typeof process === 'undefined' ? undefined : process.env['SANAA_LIMIT_' + name];
  const value = Number(configured);
  return Number.isSafeInteger(value) && value >= fallback ? value : fallback;
}

export const studioLimits = {
  canvasLayers: budget('CANVAS_LAYERS', 500),
  canvasPages: budget('CANVAS_PAGES', 32),
  canvasArtboards: budget('CANVAS_ARTBOARDS', 32),
  projectMarkers: budget('PROJECT_MARKERS', 500),
  projectItems: budget('PROJECT_ITEMS', 2_000),
  projectTracks: budget('PROJECT_TRACKS', 24),
  projectTextBytes: budget('PROJECT_TEXT_BYTES', 2 * 1024 ** 2),
  projectNodes: budget('PROJECT_NODES', 100_000),
  projectDepth: budget('PROJECT_DEPTH', 24),
  renderSegments: budget('RENDER_SEGMENTS', 2_000),
  renderInputs: budget('RENDER_INPUTS', 256),
  renderBytes: budget('RENDER_BYTES', 512 * 1024 ** 2),
  concatClips: budget('CONCAT_CLIPS', 64),
  mediaBytes: budget('MEDIA_BYTES', 64 * 1024 ** 2),
  documentBytes: budget('DOCUMENT_BYTES', 256 * 1024 ** 2),
  uuidBatch: budget('UUID_BATCH', 256),
  craftStepOutputBytes: budget('CRAFT_STEP_OUTPUT_BYTES', 4 * 1024),
  craftOutputBytes: budget('CRAFT_OUTPUT_BYTES', 16 * 1024),
  craftStepParameterBytes: budget('CRAFT_STEP_PARAMETER_BYTES', 16 * 1024),
  craftParameterBytes: budget('CRAFT_PARAMETER_BYTES', 32 * 1024),
  jsonRequestBytes: budget('JSON_REQUEST_BYTES', 4 * 1024 ** 2),
};
