# Canvas letters a chosen font lacks

Branch `fix/missing-letters`, commit `fc4f1831736df539a689456a27826c217b3559b0`, based on `50c6f8e` (`fix/canvas-font-wrap`, not merged).

## Cause
The chosen-font outline engine laid every line out with that one font and never asked whether the font had the
characters. A missing glyph's empty outline (or, in Boldonse, its box) was drawn as if it were the letter.
This also hid an accent typed as letter plus mark in plain Latin text when the font lacked the loose mark (Abel).

## What changed
- Letters the font lacks are drawn in Arimo, same size and baseline, in order; a letter and its marks stay together.
- Line breaking measures each part with the typeface that draws it.
- A line with a character neither typeface has stays as text, as default text does; the other lines keep the chosen font.
- Text the font has whole gives identical path data (pinned by a test with hashes recorded from the old code).
- Default text and fallback share one file loader, run splitter and font directory.
- `fonts.outline` now returns `{ path, lines: [{ row, text }] }` for text with such lines; otherwise a string, as before.

## What still cannot be outlined
- Chinese, Japanese, Korean, Hebrew, Arabic, emoji and other characters neither typeface has, unless the chosen font
  has them. They are visible as text, drawn with the viewing computer's fonts; a computer with no font for them shows boxes.
  The whole wrapped line holding one is in the default typeface, including its Latin words.
- A right-to-left line missing any letter stays as text as a whole.
- A font that maps a character to a blank or box glyph of its own, not its "missing" glyph, is taken to have it.
- No kerning across a change of typeface.
- A letter the chosen font does have is drawn in it even inside a foreign word: Boldonse has the letter mu, so it
  stands out in the Greek line.

## Outlines saved with documents
Documents store the text and the font id, not outlines. The editors ask for outlines when the page loads, so an old
document is redrawn the next time it is opened in the new build. SVG and PNG files already exported to the Library
stay as they were until exported again.

## Checks on the final commit (Node 24, workflow order, none chained)
| Step | Exit | Counts |
|---|---|---|
| gates-install | 0 |  |
| gates-apt-ffmpeg | 0 |  |
| build | 0 |  |
| ci-workflow | 0 |  |
| lint-ox | 0 |  |
| lint-hooks | 0 |  |
| lint-es | 0 | 0 errors, 2 line-count warnings in untouched tests |
| boundaries | 0 |  |
| typecheck-node | 0 |  |
| typecheck-dom | 0 |  |
| parity | 0 |  |
| i18n-check | 0 |  |
| test | 1 | 1631 tests: 1627 pass, 2 fail, 2 skipped |
| metrics | 0 |  |
| emit-node | 0 |  |
| emit-dom | 0 |  |
| craft-install | 0 |  |
| craft-apt-bubblewrap | 0 |  |
| craft-launcher-build | 0 |  |
| craft-tests | 0 | 20 pass |
| shell-install | 0 |  |
| shell-build | 0 |  |
| test-shell-browser | 1 | 0 of 5 pass (4 menu-row pictures and their parent) |
| test-shell-sweep | 0 | 1 pass |

No repair followed this run, so it is the run on the final commit.

### Failures, compared with `origin/main` (`24b8e89`) on this machine
- `test`, "opencode with Full CLI access off refuses to run even when signed in to SubQ": fails the same way on main.
- `test`, "Codex usage limits in structured errors preserve the reset time": fails the same way on main. The file
  (`packages/chat-agent/tests/cli-failure.test.ts`) passes 13 of 13 with `GIT_CONFIG_COUNT` unset.
- Main's `test`: 1635 tests, 1631 pass, 2 fail, 2 skipped.
- `test-shell-browser`: fails on main with the same pixel differences (4.40, 7.15, 4.34, 7.07%).

### Not run
- `playwright-core install --with-deps chromium`: Chromium was preinstalled and used.
- Uploads, the pull request body check and `renew:shell-pictures` (need GitHub).
- The Electron app was not launched. The desktop payload was staged with `--path-only`, copied outside the repo and
  its server outlined Cyrillic and Greek from its own `fonts` directory; without that directory the request fails.
- The bug was not recorded in the owner's bug database, which is not on this machine.

## Tests first
Against `50c6f8e`, the new tests gave 15 pass and 7 fail (three test files); on the final commit they pass.

## Tried in the built Studio (real Chromium, throwaway data folder)
One artboard, the same text in Abel, Boldonse and no chosen font.
- Before: Abel left Russian, Greek, Chinese, emoji and loose accents blank; Boldonse drew its box glyph.
- After: all of it is visible in the design editor, sketch editor, SVG opened alone and PNG, with the same line breaks.
- Resizing the Abel box rewrapped it; undo gave back an identical SVG; after a server restart the SVG was identical.
- In the PNG, emoji come out as a broken black shape on this machine, also before the change and with no chosen font.
- The sketch editor logs `atob` errors to the console, before and after; the picture still draws.

![Design editor](pictures/design-before-after.png)
![Sketch editor](pictures/sketch-before-after.png)
![SVG alone](pictures/export-svg-before-after.png)
![PNG](pictures/export-before-after.png)
![After resizing](pictures/after-resized.png)
![After restart](pictures/after-reopened-design.png)
