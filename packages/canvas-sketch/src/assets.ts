/**
 * Says where the host serves the sketch library's fonts; without this it uses a public CDN. Call it before loading the view,
 * which is why this entry imports nothing.
 */
export function serveSketchAssets(url: string) {
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: url });
}
