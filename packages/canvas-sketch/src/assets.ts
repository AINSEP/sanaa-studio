import served from '../asset-root.json' with { type: 'json' };

/**
 * Says where the host serves the sketch library's fonts; without this it uses a public CDN. Call it before loading the view,
 * which is why this entry imports no library code.
 */
export function serveSketchAssets(page: string) {
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: new URL('/' + served.root, page).href });
}
