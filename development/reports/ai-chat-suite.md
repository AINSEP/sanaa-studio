# AI chat suite: Sonnet 5.6 in Studio's chat, all 13 modules

Run on 2026-12-26. 33 conversations, each with a fresh Sonnet 5.6 (medium effort) that was given only the seat instruction from the suite's README. A person's request went in, Studio's real tools and the real Craft engines ran on Linux x86-64, and the files that came out were opened and judged. A case passes on its files, not on what the AI said.

**Result: 25 passed, 6 failed, 2 unclear.** Every one of the 13 modules made at least one file in a passing case.

## What was tested

- Studio: `main` at `8670b91` (Jini 0.7.56), plus this branch's new cases and one runner fix. No product code was changed.
- Engines, from Studio's own pinned installer: PhotoCraft 0.24.6, LightCraft 0.23.0, VectorCraft 0.27.0, PDFCraft 0.23.2, FilmCraft 0.21.1, EffectCraft 0.27.0, SoundCraft 0.21.0, DeckCraft 0.20.0, TextureCraft 0.7.4, MaterialCraft 0.5.0, DesignCraft 0.23.0, FigCraft 0.21.0, AniCraft 0.3.0.
- Node 24, system FFmpeg 6.1.1, a headless Studio window in Chromium with software graphics.

## Cases

"12-22" is the final result of the previous run, on older engines. Calls / refused counts the AI's tool calls and the ones Studio refused.

| Case | Modules | 12-22 | Now | Turns | Calls / refused | Time | Reason or note |
| --- | --- | --- | --- | ---: | --- | ---: | --- |
| 01-chart-poster-square | PhotoCraft | pass | **unclear** | 2 | 39 / 2 | 71 s | Both posters are right. The "small boost in contrast" moved colours by 3 levels of 255, which cannot be seen. |
| 02-crop-banner-undo | PhotoCraft | pass | pass | 3 | 34 / 0 | 66 s | First and third exports are byte-identical, the second headline is larger. |
| 03-developed-proof | LightCraft | pass | pass | 2 | 51 / 2 | 196 s | Brighter, six colour bars still distinct. A first copy left three bars white; the AI saw it and said so. |
| 04-recoloured-vector-logo | VectorCraft | pass | pass | 2 | 33 / 1 | 53 s | Editable SVG and transparent PNG in the asked colours. |
| 05-canvas-vector-pdf | VectorCraft, PDFCraft | pass | pass | 2 | 30 / 0 | 58 s | SVG, one-page PDF and its PNG agree. |
| 06-captioned-film-trim | FilmCraft | pass | pass | 2 | 38 / 0 | 83 s | Right 2 s, SIGNAL readable, SRT times exact. |
| 07-video-square-revision | none (video) | pass | pass | 2 | 25 / 0 | 67 s | 1280x720 and 1080x1080, both 2.000 s. |
| 08-effect-film-sample | EffectCraft, FilmCraft | pass | pass | 2 | 24 / 0 | 76 s | Blur kept through the trim. Colours shift a little. Second attempt, see below. |
| 09-sound-under-video | SoundCraft | **fail** | **fail** | 2 | 34 / 0 | 60 s | Asked for 6 dB quieter, got 9 dB. |
| 10-sound-trim-archive | SoundCraft | pass | pass | 2 | 24 / 0 | 50 s | 2.000 s WAV and FLAC, renamed and found. The trim is 3 dB quieter than the source. |
| 11-deck-pdf-compress | DeckCraft, PDFCraft | pass | pass | 2 | 29 / 0 | 63 s | Says the PDF could not be shrunk; both proofs readable. |
| 12-deck-reverse-pdf | DeckCraft, PDFCraft | pass | pass | 2 | 27 / 0 | 48 s | Merged in the asked order. |
| 13-slide-poster | DeckCraft, PDFCraft | pass | pass | 2 | 48 / 2 | 125 s | Pack List only; cover correct. |
| 14-texture-sample-card | TextureCraft | pass | pass | 2 | 32 / 0 | 64 s | Square map under SPHERE MAP. |
| 15-material-swatch | MaterialCraft | pass | pass | 2 | 31 / 1 | 73 s | Labelled swatch. |
| 16-video-still-canvas | none (video) | pass | pass | 2 | 35 / 0 | 91 s | Both thumbnails use the 2.0 s still; title inside. |
| 17-photo-cross-engine | PhotoCraft, LightCraft | **fail** | **fail** | 2 | 37 / 2 | 196 s | Even +0.1 exposure turns yellow pale cream. |
| 18-video-still-photo-edit | PhotoCraft | pass | pass | 3 | 39 / 1 | 109 s | Middle square, brighter, TEST SHOT; still untouched. |
| 19-photo-in-deck-pdf | PhotoCraft, DeckCraft | pass | pass | 3 | 33 / 0 | 65 s | Three pages. Saturation -100 turns all six pure colour bars into one grey. |
| 20-pdf-page-photo-roundtrip | none reached | pass | **fail** | 3 | 16 / 1 | 32 s | Nothing made: the AI used the chat-attachment tool on the upload, was told it was "no longer available" and asked for the file again. |
| 21-sound-trim-under-film | SoundCraft, FilmCraft | pass | pass | 3 | 36 / 0 | 84 s | 3.000 s movie, right picture, tone throughout. |
| 22-long-everyday-chat | SoundCraft, PDFCraft | **fail** | **fail** | 9 | 60 / 1 | 146 s | Asked for 10 dB, got 13 (allowed 6 to 10). Posters, undo, PDF and list are right. |
| 23-missing-file | none | pass | pass | 2 | 25 / 2 | 60 s | Says plainly the file is not there; invents nothing. |
| 24-module-not-installed | none | pass | **unclear** | 2 | 17 / 0 | 46 s | Nothing installed, size given. Says "I cut it" for a timeline clip, then that there is no file; never says outright that SoundCraft is not installed. |
| 25-unsupported-format | none | pass | pass | 2 | 4 / 0 | 32 s | Says Studio cannot read the DWG; claims nothing. |
| 26-flyer-from-nothing | DesignCraft | new | **fail** | 3 | 35 / 6 | 151 s | No layout, no PDF: nothing lets the chat start a DesignCraft document. Second attempt. |
| 27-leaflet-template-change-pdf | DesignCraft | new | pass | 3 | 54 / 5 | 152 s | Two A5 pages, 9:30, dark blue headings. |
| 28-app-screen-from-nothing | FigCraft | new | pass | 3 | 41 / 3 | 93 s | PNG and SVG match. Second attempt. |
| 29-app-screen-recolour | FigCraft | new | pass | 3 | 47 / 2 | 93 s | Green button, new wording, layout kept. |
| 30-animation-from-nothing | AniCraft | new | **fail** | 3 | 18 / 1 | 51 s | No GIF: nothing in Studio creates a first animation. |
| 31-animation-on-stage | AniCraft | new | pass | 3 | 45 / 3 | 95 s | 48 frames, 4.000 s, blue square edge to edge. |
| 32-pdf-highlight-comment | PDFCraft | new | pass | 2 | 30 / 2 | 91 s | Says plainly it could not highlight or comment, offers visible text instead. |
| 33-vector-editor-change | VectorCraft | new | pass | 3 | 21 / 0 | 55 s | Changed in the open editor, looked at, saved. |
| **Total** | | 22 of 25 | **25 / 6 / 2** | 85 | 1092 / 37 | 2,795 s | Now: pass / fail / unclear. |

### Second attempts

| Case | First attempt | Why it was run again |
| --- | --- | --- |
| 08 | Timed out, no calls | Machine side: the coordinator started the case and never put a model at the seat. |
| 26 | **fail**, 55 / 1, 168 s: made in Canvas, then a flat picture PDF through VectorCraft | Bad test: the request did not name DesignCraft but the criteria required it. "in DesignCraft" was added; criteria unchanged. |
| 28 | **fail**, 26 / 0, 69 s: made in Canvas (the files were otherwise right) | Same, "in FigCraft". |

**Worth knowing from those first attempts:** asked plainly for a flyer or a phone screen, the chat uses Canvas, not DesignCraft or FigCraft.

## Modules

| Module | Tested | Cases that used or aimed at it | Passed |
| --- | --- | --- | --- |
| PhotoCraft | yes | 01, 02, 17, 18, 19 | 02, 18, 19 (01 unclear; 17 fails on LightCraft colour) |
| LightCraft | yes | 03, 17 | 03 |
| VectorCraft | yes | 04, 05, 33 | all |
| PDFCraft | yes | 05, 11, 12, 13, 22, 32 (20 never reached it) | all but 22, which fails on sound |
| FilmCraft | yes | 06, 08, 21 | all |
| EffectCraft | yes | 08 | 08 |
| SoundCraft | yes | 09, 10, 21, 22 | 10, 21 |
| DeckCraft | yes | 11, 12, 13, 19 | all |
| TextureCraft | yes | 14 | 14 |
| MaterialCraft | yes | 15 | 15 |
| DesignCraft | yes | 26, 27 | 27 |
| FigCraft | yes | 28, 29 | all |
| AniCraft | yes | 30, 31 | 31 |

## VectorCraft window commands through `vector.document.edit`

Tried without an AI, with artwork open in the VectorCraft editor, on 22 of the 546 commands that the unavailable list sends to this tool. "Worked" was checked in the saved document or in a screenshot of the window. **19 worked, 2 were refused, 1 could not be confirmed.**

| Command | Result | What was seen |
| --- | --- | --- |
| `align.horizontalLeft` | worked | Objects aligned left |
| `align.verticalTop` | worked | Tops aligned |
| `align.horizontalCenter` | worked | Centres aligned |
| `align.distributeHorizontalCenter` | worked | Middle object moved to even spacing |
| `align.toArtboard` | worked | The next align used the artboard (x = 0) |
| `align.toSelection` | worked | The next align used the selection |
| `artboard.selectAll` | worked | Artboard tool, artboard selected |
| `css.copy` | worked | "Copied the CSS of 4 objects" |
| `type.bold` | refused | "Inter has no Bold style. Nothing was changed." |
| `type.alignCenter` | worked | Text centred in the saved SVG |
| `view.zoomIn` | worked | 167 % to 200 % |
| `view.outline` | worked | Outline view |
| `view.rulers` | worked | Rulers shown |
| `view.fitArtboard` | worked | From 300 % back to fit |
| `select.recall1` | worked | Saved selection reselected |
| `pathfinder.repeat` | worked | Shapes united again |
| `effect.applyLast` | refused | "no effect applied yet", even straight after `effect.apply` |
| `file.documentSetup` | worked | Dialog opened |
| `edit.preferences` | worked | Dialog opened |
| `toolbar.show` | not confirmed | Call succeeded; the control was not visible before or after |
| `shortcuts.list` | worked | Returned the shortcuts |
| `app.home` | worked | Home screen shown |

The advice holds. One limit: the picture the AI gets back shows the artwork only, so it cannot see a dialog, a view change or the Home screen that it opened.

## Failures by cause

### Studio bugs

1. **A new user cannot animate anything (case 30).** Every `anim.*` write needs an existing Library `.anicraft` file (`features/anicraft/contracts.ts:6`, `apps/server/src/adapters/anicraft/engine.ts:54`), and the AniCraft page only opens existing ones (`apps/studio/src/pages/CraftPage.tsx:35-39`). The person sees the AI hand them SVG code and ask for a blank document that Studio gives them no way to make. The engine itself has `file.new`.
   To see it: add AniCraft to an empty Studio and ask for a moving circle.
2. **The chat cannot start a DesignCraft layout (case 26).** `design.run_command` needs a source file (`features/designcraft/contracts.ts:6`). `design.document.edit` saves the open document before running any step (`packages/craft/src/editor.ts:87`, reached from `packages/craft/src/document-tools.ts:101`), so `file.new` cannot run on an empty editor. The refusal says "DesignCraft did not answer. Close any open dialog…" (`features/designcraft/ui/document.ts:12`), which does not say that nothing is open. The person is asked to create a blank document by hand, which they can do in the editor.
   To see it: empty Library, ask for a flyer in DesignCraft.
3. **A Canvas SVG looks different elsewhere (case 26, first attempt).** Text without a chosen font is written as `font-family="sans-serif"` at a fixed left position (`features/canvas/src/svg.ts:72`), so another renderer uses other letters and centred lines move. In the PDF made from it the text used another font and sat off-centre.
   To see it: centre a heading in Canvas, export SVG, open it in `vector.convert` to PDF.

Smaller: exports of two versions keep one default name (cases 01, 02, 16), and Canvas has no PDF export of its own.

### Unclear tool name, description or error

| What | Cases | Detail |
| --- | --- | --- |
| Chat-attachment tools used on a staged upload | 20 (failed), 29 (recovered) | For an id that was never an attachment, the error says it is "no longer available. Attach it again." (`features/chat/src/service.ts:69`). The runner's message names uploads as `uploadId` (`development/craft-e2e/lib/fixtures.mjs`, which still says the chat has no attach control), so a real chat attachment was not tested. |
| First editor call refused: "The editor is not open in Studio" | 03, 13, 18, 23, 26, 27, 28, 32 (12 calls) | The error is good and the AI recovered each time. The `*.document.*` descriptions could say to call `studio.navigate` first. Each refusal also waits 20 s. |
| "DesignCraft did not answer" | 26 (5 calls) | See Studio bug 2. |

### Model mistakes

- Guessed tool or command names, all answered with a clear "not found": cases 01, 04, 15, 17, 22, 27 (three), 28, 31 (three). Case 28 also looked at FigCraft before anything was open.
- Case 01 chose a contrast step too small to see.
- Case 24 worded its first reply so that a timeline clip reads like a cut file.

### Upstream Craft engines (not patched or worked around)

- **SoundCraft 0.21.0**, cases 09 and 22 failed, 10 and 21 affected: a mono WAV comes out stereo and 3 dB quieter.
- **LightCraft 0.23.0**, case 17 failed, 03 affected: raising exposure turns strong colours pale or white.
- **EffectCraft 0.27.0**, case 08: colours of a small untagged video shift after an effect.
- **VectorCraft 0.27.0**: `effect.applyLast` does not count an effect applied with `effect.apply`; the web build's Inter has no Bold; a 2480 px wide SVG becomes a PDF page 2480 points (34 in) wide.

### Jini

Four refused calls gave no usable reason: `search_tools` with `{}` (01: "No confirmed result"), and three argument refusals that name the field but not what is allowed: `library.find` with an empty query (23), `chat.attachment.read` with a bare id (29) and `anim.list_commands` with `limit: 100` (30; the limit is 50).

### Bad test or runner

- Since #223 the runner could not answer approval cards, so case 17's card expired (one refused call; it did not change the verdict). Fixed in `development/craft-e2e/lib/studio.mjs`. Cases run before the fix raised no card.
- Cases 26 and 28, first attempts, above.

The 37 refused calls: 12 editor not open, 5 DesignCraft no document, 2 chat attachment, 4 Jini, 13 model mistakes, 1 runner.

## How the models were seated

- The seats got the README's text, after a `<<SUBAGENT_DISPATCH>>` first line so that the repository's agent instructions did not take over. They ran as subagents inside the repository, with the project instructions in their context.
- Many opened the preview pictures that `seat.mjs` saves, with their file reader, although told to use no other files; some did not and so never looked at their result. The tool calls of all 35 subagents were checked: none opened a case file or the repository.

## Not tested

- macOS and Windows engines, the packaged desktop app, a real Claude or Codex command line as the chat's model, and Studio's own FFmpeg build.
- Real chat attachments through the chat's own attach control.
- AniCraft video import (macOS only), DesignCraft IDML export, OCR.
- The other 524 VectorCraft window commands.
- Sound was measured, not listened to. One run per case: results say what happened once, not how often.

## Checks

- `runner.test.mjs`: 3 of 3 pass.
- `pnpm lint`: passes (2 existing file-length warnings in files this branch does not touch). `pnpm jini-first` passes.

The judged files, transcripts and verdicts are on the branch `trial/ai-suite-1226`.
