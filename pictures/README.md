# Canvas paragraphs in a chosen font: pictures from the built Studio

Real Chromium, throwaway data folders, made-up text. A pale blue rectangle marks each text layer's box as first created (it is a separate shape layer, so it does not follow a resize).
Fonts, all open licence: Abel (narrow, the repository's test font), Boldonse (very wide and tall), Nothing You Could Do (handwriting). The in-app font catalog could not be reached from this machine.

Each board, left to right and top to bottom: paragraph with size 28; paragraph with no size (box 34 px high); heading that just fits; typed line breaks; one word wider than its box; accented and non-Latin text.
Columns: design editor (Konva), sketch editor, SVG export, PNG export.

| File | Rows | Shows |
|---|---|---|
| abel.png, boldonse.png, hand.png | before (337ab862), commit (4be3543) | Before: one long line past the box. Commit: the same line breaks in all four. The sketch editor cuts off what is outside the box. |
| default.png | before, commit | No chosen font: identical pixel for pixel in all four. |
| fixed-*.png | commit, with the sketch repair | The sketch editor now shows the same lines as the other three. |
| hands-abel.png, hands-default.png | sketch editor before and after the repair | Selected; after a hand drag (nothing moves); moved and rotated with the property fields; after move, resize and rotate by hand in the design editor. The selection frame is the same. |
| resize.png | Abel, handwriting | Before resize; box narrowed by hand; after restarting the server; the same document in the sketch editor. |

In the accented board, Abel and the handwriting font draw nothing for Greek, Cyrillic and Japanese (only the commas), and Boldonse draws missing-glyph boxes. This is the fonts' coverage: main and 337ab862 give the same empty outlines.
