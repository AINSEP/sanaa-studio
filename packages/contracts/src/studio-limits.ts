/** Product limits are read at host startup. Browser contracts use the shipped defaults. */
function budget(name: string, fallback: number) {
  const configured = typeof process === 'undefined' ? undefined : process.env['SANAA_LIMIT_' + name];
  const value = Number(configured);
  return Number.isSafeInteger(value) && value >= fallback ? value : fallback;
}

export const studioLimits = {
  canvasLayers: budget('CANVAS_LAYERS', 5_000),
  canvasPages: budget('CANVAS_PAGES', 320),
  canvasArtboards: budget('CANVAS_ARTBOARDS', 320),
  projectMarkers: budget('PROJECT_MARKERS', 5_000),
  projectItems: budget('PROJECT_ITEMS', 20_000),
  projectTracks: budget('PROJECT_TRACKS', 240),
  projectTextBytes: budget('PROJECT_TEXT_BYTES', 32 * 1024 ** 2),
  projectNodes: budget('PROJECT_NODES', 1_000_000),
  projectDepth: budget('PROJECT_DEPTH', 240),
  /** FFmpeg's time and memory grow faster than the segments do: 10,000 took 5 minutes and 4.9 GB at 1080p. */
  renderSegments: budget('RENDER_SEGMENTS', 10_000),
  /** Each distinct input is a decoder of its own: 256 at 1080p took 7 GB, and 2,560 would not fit in memory. */
  renderInputs: budget('RENDER_INPUTS', 256),
  renderBytes: budget('RENDER_BYTES', 32 * 1024 ** 3),
  concatClips: budget('CONCAT_CLIPS', 256),
  /** Videos. They are streamed to and from disk, so free disk space is what really bounds them. */
  mediaBytes: budget('MEDIA_BYTES', 16 * 1024 ** 3),
  /** Pictures and SVG are read whole and turned into data URLs, and V8 holds no string over 2^29 characters. */
  imageBytes: budget('IMAGE_BYTES', 256 * 1024 ** 2),
  documentBytes: budget('DOCUMENT_BYTES', 2 * 1024 ** 3),
  uuidBatch: budget('UUID_BATCH', 10_000),
  craftStepOutputBytes: budget('CRAFT_STEP_OUTPUT_BYTES', 40 * 1024),
  craftOutputBytes: budget('CRAFT_OUTPUT_BYTES', 160 * 1024),
  /** A step goes to some engines as one command-line argument, and Linux takes none of 128 KiB or more. */
  craftStepParameterBytes: budget('CRAFT_STEP_PARAMETER_BYTES', 120 * 1024),
  /** All the steps' arguments together stay under macOS's 1 MiB command line. */
  craftParameterBytes: budget('CRAFT_PARAMETER_BYTES', 512 * 1024),
  jsonRequestBytes: budget('JSON_REQUEST_BYTES', 40 * 1024 ** 2),
};
