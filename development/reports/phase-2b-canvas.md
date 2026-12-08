# Phase 2b · Canvas

## Built

- The feature owns `CanvasEngine` in `features/canvas/src/ports.ts`. Rendering projects a Sanaa document into an artboard scene, reports hit IDs and transformed pixel bounds, and emits validated gesture intents. It does not write to the document. Both adapters run the same conformance suite exported from `@sanaa/canvas/testing`.
- Design and Photo default to the lazy-loaded Konva editor. It supports pointer selection, Shift/Cmd/Ctrl multi-selection, dragging, resize and rotation handles, wheel zoom, background pan, fit, and alignment guides. Shapes snap during dragging to artboard and layer edges and centers within six screen pixels.
- Sketch defaults to Excalidraw **0.18.1**. Freehand drawing, selection and transformation of ink, panning, zooming and erasing have Sanaa tool equivalents. Existing artwork and images appear as locked backing layers in Sketch. Ink saves as an ordinary SVG path with normalized stroke points, so it survives an engine change, reload, PNG export and undo. No Excalidraw scene or history is saved. Package fonts are served locally. The Jini 0.7.8 migration is recorded in [Jini requests](../jini-requests.md).
- `canvas.engine.set` changes the mode or engine on one document. `canvas.engine.list`, `canvas.interaction.get`, `canvas.hit_test` and the existing canvas state and locator tools supply read-side context. Studio dispatches edits through `invoke` using the same registry as other callers.
- A completed move, resize or rotation writes one revision-checked `canvas.layers.pose` batch. One undo restores the whole gesture, even if it affected multiple layers. Selection, pan, zoom and the active Sketch tool use `canvas.interaction.set` and do not consume that undo step.
- SVG files can be picked or dropped on the canvas. The importer converts simple paths, groups of paths and basic shapes with solid paint into path layers. Paper.js implements the feature's `VectorGeometry` port. `canvas.path.union`, `canvas.path.subtract` and `canvas.path.intersect` operate on two filled top-level layers. The SVG editor preview is retired. A headless SVG painter remains for Sharp PNG export and Sketch backing artwork.

## Decisions and limits

- Engine and mode are stored per document. Old documents without those fields open as Design using the configured default. Selection and camera are per artboard and last for the current server session.
- The document keeps normalized, unrotated layer boxes. Read-side hit tests use transformed boxes for paths, images and text, not pixel alpha or exact Bézier containment. Shape hit tests account for ellipses. Single layers can resize freely. Group and multi-selection corner handles use proportional scaling so the gesture does not introduce skew.
- SVG import intentionally excludes transforms, stylesheets, resources, scripts, text, gradients and filters. One operation imports the painted shapes together. Booleans replace their operands on success and keep the first operand's fill. Subtract uses selection order. An empty result refuses without deleting either input. SVG export, a pen tool, path editing and richer Sketch tools are not built.
- Undo still has one persisted previous snapshot. There is no multi-step history, pressure-sensitive ink, marquee in the design editor, or dedicated photo-processing mode. The Sketch UI exposes a small Sanaa toolbar instead of the upstream file, collaboration and history controls.

## Verification

| Check | Result |
| --- | --- |
| Frozen offline install | Passed with `--ignore-scripts` to avoid downloading a desktop binary. The Jini lock stayed at 0.7.7. |
| Targeted canvas tests | 11 passed. They cover both engine contracts, the Paper geometry contract, native gesture translation, snapping, group movement, atomic undo, SVG import and ink. |
| Serial `pnpm check` | Exit 0. Lint, boundaries, typecheck, English dictionary and metrics passed. Parity passed for 36 operations and 56 marked controls. All 33 tests passed with no skips. |
| `pnpm build` | Exit 0. Vite reported ignored upstream module directives and chunks over 500 kB. |
| Compiled server | `SANAA_READY http://127.0.0.1:52975`. The isolated HTTP smoke verified engine defaults, batch poses and undo, hit testing, SVG import, all three booleans, Sketch ink, PNG bytes and a local WOFF2 response. The server exited cleanly and released its lock. |
| Live pointer walkthrough | Not verified. Installed headless Chromium exited under the sandbox, and interactive approval was unavailable for both the escalation and the isolated browser session. No packaged Electron window was opened. |

The early build stopped at `Could not resolve "jsdom/lib/jsdom/living/generated/utils"`. Paper's optional DOM bridge is now external to the bundle. Geometry runs without jsdom or native canvas, and the compiled smoke exercised it. [Paper.js bundler issue](https://github.com/paperjs/paper.js/issues/2050)

During development, typecheck flagged the native event type and `Property 'area' does not exist on type 'PathItem'`. Lint reported `Function 'snapshotPoses' has a complexity of 15. Maximum allowed is 10`. The first intent test after tightening the port exposed a callback returning the result of `Array.push` with `1 !== true`. These were corrected before the passing serial gate.

The live browser attempt returned `browserType.launch: Target page, context or browser has been closed` and exited with `signal=SIGTRAP`. The separate browser tool returned `MCP tool call cancelled: interactive approval is unavailable in exec mode`. The automated engine contracts and compiled HTTP smoke do not replace a visual walkthrough.

## Try it

```sh
pnpm build
SANAA_DATA_DIR="$(mktemp -d .cache/canvas-try.XXXXXX)" node apps/server/dist/server.mjs
```

Open the printed loopback address and choose **Canvas**. Create a Design canvas and add two shapes. Drag one near the artboard center, then resize and rotate it with the handles. Shift-click to select both, drag them together, and undo. Drop a simple SVG file, select two filled layers, and try a boolean operation. Add an image from Library, switch the canvas to Sketch, and draw or erase ink over it. Switch back and export a PNG to see the same document in both engines.

For a focused run:

```sh
node --conditions=@sanaa/source --import tsx --test --test-concurrency=1 features/canvas/tests/*.test.ts
```

No commit or push was performed.
