# Canvas default text: trial of 2026-12-26

Built server, throwaway data folder, Chromium 1.63 (Playwright), Linux, Node 24.
Branch `fix/canvas-svg-default-font` at 426f004, compared with `main` at 6a998a8.
Artboards are 1200 x 900 units. Canvas pictures were taken at 3 device pixels a CSS pixel.
Magenta squares in the corners mark the artboard for measuring.

In each sheet: Konva canvas (top left), Excalidraw canvas (top right), SVG export in Chromium (bottom left), PNG export (bottom right).

- `pictures/bN-branch.png`, `pictures/bN-main.png`: boards 1 to 6.
- `pictures/b7-png-export-crop.png`: part of the very large board's PNG export, past the outline budget.
- `pictures/typing-and-zoom.png`: Greek typed in Konva; the sketch editor about 3.5 s after a change (before its 4 s poll); then zoomed.
- `pictures/sketch-editor-on-open-*.png`: the sketch editor before and after the repair.
- `measurements.csv`: ink edges of every text layer of boards 1 to 3 in artboard units, against the PNG export and against the SVG.

The `main` sketch pictures were taken with the sketch-editor repair applied to a local copy of `main`; without it that editor opens empty.
The 1x PNG export is only accurate to about 0.4 units. The `rsvg3x` rows render the same SVG with the PNG exporter's renderer at 3x.

## Largest edge difference, branch, boards 1 to 3, against the SVG
| picture | units | share of font size |
|---|---|---|
| Konva | 0.16 | 0.44% |
| Excalidraw | 0.22 | 1.22% (18-unit text; 0.42% elsewhere) |
| PNG renderer at 3x | 0.04 | 0.22% |

## `main`, board 1, against its own PNG export
| layer (size) | Konva | Excalidraw | SVG in Chromium |
|---|---|---|---|
| headline (120) | 72.64u (60.53%) | 72.58u (60.48%) | 72.64u (60.53%) |
| paragraph (40) | 15.35u (38.38%) | 15.38u (38.45%) | 15.37u (38.42%) |
| small (18) | 44.08u (244.89%) | 44.06u (244.78%) | 44.01u (244.5%) |
| tiny (12) | 21.9u (182.5%) | 22.88u (190.67%) | 22.77u (189.75%) |
