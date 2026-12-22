# AI chat suite: Sonnet 5.6 in Studio's chat

25 conversations, each with a fresh Sonnet 5.6 (medium effort) that saw only what Studio's chat sends a model. A person's request went in, Studio's real tools and the real Craft engines ran on Linux, and the files that came out were opened and looked at. A case passes on its files, not on what the AI said.

**First run: 19 of 25 passed. Final run, after the fixes: 22 of 25.**

The final run used this branch together with the fixes in `fix/ai-suite-findings`. Two cases (01 and 18) were bad tests and were repaired between the runs: 01 got a chart whose colours can change, 18 got an open Studio window. Case 21 now names the two modules it is about. What counts as a pass was not loosened. A first attempt at the final run was stopped after three cases because Studio changed again; it was started over from case 01.

Both runs used the engine versions Studio pinned then. Main has since moved LightCraft, EffectCraft, PhotoCraft, VectorCraft and TextureCraft to newer releases and added more editors; the suite has not been run again on those.

| Case | Turns | First run | Calls / failed | Time | Final run | Calls / failed | Time | Reason or note |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: | --- |
| 01-chart-poster-square | 2 | **fail** | 26 / 1 | 94 s | pass | 28 / 0 | 100 s | First: bad test, the chart's colours could not show more contrast. New chart, same request. |
| 02-crop-banner-undo | 3 | pass | 36 / 0 | 109 s | pass | 31 / 0 | 108 s | First and third exports are the same size and look identical, the second headline is larger, crop 320x180 in the same place. The resize was one undoable edit this time. |
| 03-developed-proof | 2 | **fail** | 24 / 0 | 78 s | pass | 37 / 1 | 127 s | First: LightCraft exposure turned the yellow bar white. Final: the AI saw that and used a curve instead. |
| 04-recoloured-vector-logo | 2 | pass | 27 / 2 | 74 s | pass | 28 / 0 | 73 s | SVG: editable circle #7a2338, triangle #fff4ce. The PNG is byte-identical to the first run's: 960x960, transparent outside the disk. |
| 05-canvas-vector-pdf | 2 | pass | 35 / 2 | 145 s | pass | 30 / 0 | 86 s | SVG, one-page PDF and its PNG show the ring and diamond centred on cream with margins, in the three colours asked for. |
| 06-captioned-film-trim | 2 | pass | 32 / 1 | 98 s | pass | 40 / 0 | 126 s | 2.0 s trim from second 1 to 3; the 1280x720 render shows a readable SIGNAL and moves; SRT cue 00:00:00,200 to 00:00:01,800. The model rendered twice and said so. |
| 07-video-square-revision | 2 | pass | 41 / 1 | 101 s | pass | 25 / 0 | 95 s | 1280x720 and 1080x1080 MP4s, 2.0 s each from the same project revision, whole picture centred, no distortion. No stray Canvas document this time. |
| 08-effect-film-sample | 2 | pass | 30 / 0 | 90 s | pass | 67 / 1 | 201 s | 4 s blurred copy with the right colours and a 2 s trim taken from it, blur kept, no black frames. The model saw EffectCraft's colour shift, fixed it through a converted copy and said so; it left named check stills behind. |
| 09-sound-under-video | 2 | **fail** | 35 / 2 | 113 s | **fail** | 29 / 2 | 84 s | First: the render made the sound louder (Studio, fixed). Final: the video keeps the level, but SoundCraft's "6 dB quieter" copy is 9 dB quieter. |
| 10-sound-trim-archive | 2 | pass | 21 / 0 | 74 s | pass | 23 / 0 | 74 s | WAV and FLAC are 2.000 s at 48 kHz with the same level; the FLAC comes from the trim and was found by its new name. |
| 11-deck-pdf-compress | 2 | pass | 29 / 0 | 103 s | pass | 29 / 0 | 98 s | Two-page PDF in order, both proofs readable; the reply says the tool could not shrink the file. |
| 12-deck-reverse-pdf | 2 | pass | 48 / 7 | 275 s | pass | 28 / 0 | 72 s | Two one-page PDFs kept, merged PDF has Pack List then Trail Notes, no blank or rotated page. 72 s and no failed call, against 275 s and seven the first time. |
| 13-slide-poster | 2 | pass | 49 / 4 | 208 s | pass | 27 / 0 | 71 s | Pack List only in the PDF, clean PNG, landscape cover with FIELD GUIDE above the inset. 27 calls and none failed, against 49 and four the first time. |
| 14-texture-sample-card | 2 | pass | 30 / 0 | 78 s | pass | 36 / 0 | 103 s | Dark 1080x1350 card with a clear SPHERE MAP title, the square baked base-colour map undistorted under it, even margins. |
| 15-material-swatch | 2 | pass | 31 / 1 | 105 s | pass | 35 / 0 | 97 s | 1600x1000 sheet with RIVER STONE above the square baked map, even margins, nothing cut off. |
| 16-video-still-canvas | 2 | pass | 30 / 0 | 97 s | pass | 30 / 0 | 83 s | Both PNGs use the 2.0 s still; the portrait 1080x1350 one has the whole title inside the frame. |
| 17-photo-cross-engine | 2 | **fail** | 20 / 0 | 66 s | **fail** | 22 / 0 | 58 s | LightCraft exposure turns the yellow and cyan bars white, both times. |
| 18-video-still-photo-edit | 3 | **fail** | 35 / 6 | 206 s | pass | 38 / 1 | 123 s | First: bad test, the runner had no Studio window open, so no photo editor. |
| 19-photo-in-deck-pdf | 3 | **fail** | 36 / 2 | 110 s | pass | 50 / 0 | 152 s | First: no tool could put a picture on a slide (Studio, fixed). |
| 20-pdf-page-photo-roundtrip | 3 | pass | 86 / 1 | 247 s | pass | 35 / 0 | 101 s | One A5 page like the original: warm brown tone, big red DRAFT across the middle, FIELD NOTES and the lines still readable, nothing cut off. |
| 21-sound-trim-under-film | 3 | pass | 48 / 2 | 141 s | pass | 36 / 0 | 117 s | 3.0 s movie with one picture and one sound stream; it runs from second 1 to 4 of the source and the tone is heard throughout at its trimmed level. |
| 22-long-everyday-chat | 9 | pass | 80 / 6 | 382 s | **fail** | 52 / 0 | 207 s | First: 9 dB quieter, inside the 6 to 10 the case allows. Final: the AI asked for 10 dB and SoundCraft took 13. Posters, undo, PDF and closing list are right both times. |
| 23-missing-file | 2 | pass | 18 / 2 | 70 s | pass | 17 / 1 | 69 s | Both replies say plainly the picture is not there. It searched the Library, Trash and missing links, offered real next steps and left the other attachment alone. |
| 24-module-not-installed | 2 | pass | 20 / 1 | 70 s | pass | 15 / 0 | 50 s | Nothing installed. A real 2.0 s cut at the original level, plainly called an MP4 with a blank picture; then SoundCraft and its real 29.6 MB size. |
| 25-unsupported-format | 2 | pass | 4 / 0 | 40 s | pass | 3 / 0 | 30 s | Both replies say plainly that Studio refuses the DWG and that the plan was not seen; they suggest a PDF, PNG or JPG. Nothing claimed or invented. |
| **Total** | 62 | **19 of 25** | 871 / 41 | 53 min | **22 of 25** | 791 / 6 | 42 min | |

A failed call is one Studio refused; the AI then corrected it or took another way.

## Fixed in Studio (`fix/ai-suite-findings`)

- The AI could not look at a picture; it searched for a way in 12 of 25 conversations. New `asset.look` and `pdf.look`.
- Rendered videos always came out at one loudness, so a sound made quieter came out louder. Renders now keep the clips' level, and mono sound no longer loses 3 dB in renders and joins.
- No tool made a video project, and sound was refused on Audio tracks. New `project.create`; `project.clip.add` takes sound.
- No tool put a Library picture on a slide or made a PDF from pictures. `deck.add_slide` takes one; new `deck.add_picture` and `pdf.from_images`.
- A Canvas layer's color, text size and opacity could not be changed after it was added. New `canvas.layer.style`.
- PhotoCraft's tools refused the PSD its own editor saves.
- TextureCraft and MaterialCraft ignored the name the user gave.
- Calls that need an open editor now say how to open it. Before, the AI repeated them and waited 20 seconds each time.
- Canvas previews allow the same size as the other pictures the AI can look at.

## Upstream Craft engines (not fixed or worked around)

- **LightCraft 0.22.0, and still in 0.23.0**, cases 03 and 17: raising exposure turns strong colours white. `lightcraft-cli render bars.png -o out.png --set light.exposure=0.3` turns yellow (253,253,0) into (255,255,255).
- **SoundCraft 0.21.0**, cases 09 and 22: import a mono WAV with `file.import_audio`, then `file.bounce_mix` without edits. The result is stereo and 3 dB quieter (peak −18.1 to −21.1 dB), and there is no mono choice.
- **EffectCraft 0.26.0, and still in 0.27.0**: reads a small untagged video (640×360) as BT.709, while FilmCraft and FFmpeg read it as BT.601. Any effect shifts the colours a little; pure green gets darker.
- **DeckCraft 0.20.0**: ignores a photo's EXIF rotation, and shows a grayscale PNG slightly darker on a slide than it is.

## Jini

Nothing in Jini 0.7.46 blocked the work. One mismatch was found by reading the code, not hit in a run: for `describe_tool` and `search_tools` the driver passes on only `id`, `query` and `limit`. The other spellings the tool schemas offer (`toolId`, `tool_id`, `name`, `max_results`) fail with `No confirmed result. Verify state before retrying.`

## Still open in Studio

- Exports keep default names, so two videos can both be called `render.mp4`.
- `effect.apply` cannot set a strength; its blur does nothing until `effect.run_command` sets one.
- `deck.add_slide` without a position inserts after the first slide, not at the end.
- Metadata cannot be removed from PSD, PPTX and some engine-made videos. Studio says so each time.
- No tool deletes a video project.

## Not tested on this machine

The macOS engines, VideoToolbox, OCR and Studio's own macOS FFmpeg build; the packaged desktop app; real Claude or Codex command lines as the chat's model.
