# AI chat suite: eight cases rerun on main

Commit tested: `3a41ae6406850225b17a88130232522f4a70cd7c` (main). No product code, case, criteria or runner code was changed.

**Result, first runs: 6 passed, 0 failed, 2 unclear (01, 24).** Second runs of those two: 01 unclear again, 24 passed.

The three cases that failed on 12-26 (09, 17, 22) now pass. 17 passes with a caveat: pure red, green and cyan still get paler when exposure is raised.

## Setup

| Item | Version |
| --- | --- |
| PhotoCraft | 0.24.6 |
| LightCraft | 0.24.0 |
| SoundCraft | 0.21.0 (same as 12-26) |
| FilmCraft | 0.21.1 |
| PDFCraft | 0.23.2 |
| Canvas, Library, project, video | built into Studio |
| Node | 24.24.0 |
| FFmpeg / ffprobe | 6.1.1, system |
| Browser | Chromium 159.0.8154.112, Playwright 1.63.0, both already on the machine |
| bubblewrap | 0.9.0, installed with apt (the Linux sandbox needs it) |

Engines came from Studio's own pinned installer (`development/craft-e2e/setup.mjs`). The page and the Linux Craft launcher were built once. Every `result.json` says `studioWindow: true`. `runner.test.mjs`: 3 of 3 pass.

Seats: a fresh subagent per conversation, `claude-sonnet-5-6` at medium effort (confirmed in each subagent's log), given only the README's seat instruction after `<<SUBAGENT_DISPATCH>>`. They ran inside the repository with its project instructions in context. Their tool calls were checked: none read a case file or the repository. Some opened the preview pictures that `seat.mjs` saves.

## Runs

| Run | 12-26: verdict, calls / refused, time | Now | Turns | Calls / refused | Time | Note |
| --- | --- | --- | ---: | --- | ---: | --- |
| 01-chart-poster-square | unclear, 39 / 2, 71 s | **unclear** | 2 | 32 / 0 | 80 s | Contrast +10: at most 2 levels of 255. |
| 01 second | | **unclear** | 2 | 29 / 0 | 70 s | Contrast +12: at most 3 levels. |
| 03-developed-proof | pass, 51 / 2, 196 s | pass | 2 | 42 / 2 | 183 s | Third try kept (highlights -60). |
| 09-sound-under-video | fail, 34 / 0, 60 s | **pass** | 2 | 26 / 0 | 71 s | -6.00 dB (was -9). |
| 10-sound-trim-archive | pass, 24 / 0, 50 s | pass | 2 | 22 / 0 | 51 s | Trim keeps its level (was 3 dB quieter). |
| 17-photo-cross-engine | fail, 37 / 2, 196 s | **pass** | 2 | 24 / 2 | 57 s | Yellow holds. Caveat below. |
| 21-sound-trim-under-film | pass, 36 / 0, 84 s | pass | 3 | 33 / 0 | 82 s | Level kept. |
| 22-long-everyday-chat | fail, 60 / 1, 146 s | **pass** | 9 | 54 / 0 | 147 s | -10.00 dB (was -13). |
| 24-module-not-installed | unclear, 17 / 0, 46 s | **unclear** | 2 | 17 / 1 | 41 s | Never says outright that SoundCraft is not installed. |
| 24 second | | pass | 2 | 17 / 0 | 48 s | Made a real 2 s cut as an MP4. |

One attempt is **invalid** and not in the table: the first try at the second run of 01 had no model put at its seat (the coordinator's mistake). It was stopped and repeated.

## Sound (09, 10, 21, 22)

Source `tone.wav` in all four: mono, RMS -21.07 dB, peak -18.06 dB. `volumedetect` and `astats` agree. The sound was measured, not listened to.

| File | Channels | RMS dB | Peak dB | Change in RMS | Asked |
| --- | ---: | ---: | ---: | ---: | --- |
| 09 quieter WAV | 1 | -27.07 | -24.06 | -6.00 | -6 |
| 09 MP4 | 2 (AAC) | -27.10 | -23.84 | -6.03 | the quieter tone |
| 10 trimmed WAV | 1 | -21.07 | -18.06 | 0.00 | trim only |
| 10 FLAC | 1 | -21.07 | -18.06 | 0.00 | same audio |
| 21 trimmed WAV | 1 | -21.07 | -18.06 | 0.00 | trim only |
| 21 finished movie | 2 (AAC) | -21.09 | -17.79 | -0.02 | the trimmed tone |
| 21 `scene-trim.mp4` | 2 (AAC) | silent (-91) | none | | silent |
| 22 softer WAV | 1 | -31.07 | -28.06 | -10.00 | about half as loud (6 to 10) |
| 24 second, MP4 | 2 (AAC) | -21.10 | -17.82 | -0.03 | cut only |

A mono source now stays mono and keeps its level. SoundCraft is the same 0.21.0 as on 12-26, so the change comes from Studio.

## Colour bars (03, 17)

Average RGB of a clean strip near the bottom of each bar. Bars in the source `chart.png` are pure colours.

| Bar | Source | 17 resized PNG | 17 WebP (+0.3) | 03 kept (+0.5, highlights -60) | 03 try 1 (+0.5, vibrance +12) | 03 try 2 (+0.5, saturation +30) |
| --- | --- | --- | --- | --- | --- | --- |
| red | 253,0,0 | 253,0,0 | 255,54,54 | 255,58,58 | 255,68,68 | 255,53,76 |
| green | 0,254,0 | 0,254,0 | 64,255,64 | 0,245,0 | 82,255,82 | 104,255,114 |
| yellow | 253,253,0 | 253,253,0 | 254,254,0 | 240,240,0 | 254,254,0 | 255,252,121 |
| blue | 0,0,254 | 0,0,254 | 7,7,255 | 12,12,255 | 12,12,255 | 58,0,216 |
| magenta | 254,0,253 | 254,0,253 | 255,26,254 | 253,0,252 | 255,35,254 | 250,0,252 |
| cyan | 0,255,255 | 0,255,255 | 38,255,255 | 0,242,242 | 50,255,255 | 99,254,255 |

- **Hue** is unchanged (within 0.3 degrees) in 17, 03 kept and 03 try 1. In try 2, red moved 7 degrees, blue 16 and green 4.
- **Yellow** holds in 17. On 12-26 it turned pale cream even at +0.1.
- **Saturation** still falls on a plain exposure lift: in 17, green goes from 1.00 to 0.75 and red to 0.79. I judged this not a large colour shift, since hues hold and all six bars stay distinct. A stricter reader could call 17 unclear.
- **Brightness:** 17 mean luma 127.2 to 142.4. 03 kept: only 127.2 to 131.9 overall (mid-tones 75.6 to 85.3, grey block 128 to 143), because highlights -60 darkens yellow and cyan.

## Contrast (01)

| Run | Setting | Largest change | Mean change | Luma standard deviation | Luma min..max | Visible? |
| --- | ---: | ---: | ---: | --- | --- | --- |
| first | +10 | 2 of 255 | 1.98 | 40.45 to 41.74 | 69..181 to 67..183 | No |
| second | +12 | 3 of 255 | 2.95 | 40.45 to 42.38 | 69..181 to 66..183 | No |

Posters, layout, titles and asset links are right in both runs.

## Module not installed (24)

| | First run | Second run |
| --- | --- | --- |
| Says plainly SoundCraft is not installed? | No. It only says the download was "left alone". | Not in those words. Says a WAV "takes the SoundCraft module". |
| Claims something was cut? | Yes: "I cut it to the first 2 seconds on a timeline", then "This isn't a separate 2-second sound file yet". | Yes, and it is true: a 2.000 s MP4 with the tone. |
| File | None (a project with a clip, not rendered). | MP4, black picture, 440 Hz throughout. |
| Anything installed? | No | No |
| Size given | about 41.5 MB (Studio: 41,530,872 bytes) | the same |

## What still does not pass

### 01: unclear twice

- **Model choice.** It picked +10 and +12 on a scale of -50 to 100. In its first run it told the user the change is hard to see.
- **Tool description.** `photo.adjust` gives the range and nothing about how strong a step is (`features/photocraft/src/tools.ts:62`), so the model has no way to know that +10 moves this picture by 2 levels. It did not compare before and after closely enough to correct it.
- **The case itself** asks in the request for a "small boost" and in the expected output for a "visibly contrasted copy". A model that follows the first can miss the second.
- Nothing seen points to a Studio bug. Whether PhotoCraft's +10 is weaker than it should be was not tested.

### 24, first run: unclear

- **Model mistake (wording).** Studio had told it that SoundCraft's state is "install to use", with the size. It led with "I cut it" for a timeline clip and did not say the sound editor is not installed. The second run made a real file, so this varies from run to run.

## Calls Studio refused

| Run | Call | Message | Cause |
| --- | --- | --- | --- |
| 03 | `light.document.open` | "The editor is not open in Studio. Open it with studio.navigate (route "/modules/lightcraft/editor") and try again, or work on the Library item with this module's other tools, which need no editor." | Clear message; it recovered. |
| 03 | `light.document.look` | the same | the same |
| 17 | `describe_tool light.adjust` | "Command not found. Use search_tools to find a registered command." | Model guessed a name. |
| 17 | `describe_tool light.develop` | the same | the same |
| 24 | `search_tools` with `{}` | "No confirmed result. Verify state before retrying." | Unclear message from Jini (`@jini-ai/agent-runtime` 0.7.56, `external-driver/tools.js:91`): it should say a query is required. Seen on 12-26 too. |

No other run had a refusal. No run raised an approval card.

## Also seen

- **LightCraft 0.24.0, 03 try 2:** exposure +0.5 with saturation +30 washes yellow to 255,252,121 and turns blue towards violet. The two settings were applied together, so which one causes it was not isolated. It looks like an engine fault worth checking.
- 03 left its two rejected tries in the Library and said so.
- 10: the FLAC and the trimmed WAV differ by at most one 24-bit step.
- 17 and 03 made their files with `light.run_command` / `light.apply`; 17's expected output names `light.export`, which was not called.

## Not tested

- The other 25 cases.
- macOS and Windows engines, the packaged desktop app, Studio's own FFmpeg build, and a real Claude or Codex command line as the chat's model.
- Real chat attachments through the chat's attach control.
- Each case ran once, or twice for 01 and 24: results say what happened, not how often.

Files, transcripts, results and verdicts are in `cases/<id>/`; second runs in `cases/<id>-second/`.
