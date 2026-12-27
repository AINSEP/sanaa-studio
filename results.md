# Removing limits the owner never asked for: results

Fix branch `fix/remove-invented-limits`, final commit `45fd202`, based on `origin/main` at `692edc1`.

**`main` moved during the run** (6 commits, now `53f95ba`). The branch does not merge cleanly: a trial merge shows conflicts, among them in the canvas renderer, FFmpeg arguments, canvas fonts, chat service and font outline files. The checks below were run on `45fd202` only, not on a merge.

## Limits

| Item | Limit | File:line | Before | After | Why / measurement |
|---|---|---|---|---|---|
| 1 | Replies at once | features/chat/src/service.ts:69 | 1 in the whole app | 1 per conversation, no cap on conversations | Two sends in one conversation still wait for each other |
| 2 | Video file | packages/contracts/src/studio-limits.ts:25 | 64 MB | 16 GiB | Streamed; bounded by free disk (statfs, 64 MiB reserve) |
| 2 | Picture / SVG file | packages/contracts/src/studio-limits.ts:27 | 64 MB (SVG 256 MB) | 256 MiB | Read whole into data URLs; V8 strings stop at 2^29 characters |
| 2 | Document file | packages/contracts/src/studio-limits.ts:28 | 256 MB | 2 GiB | Node reads no file over 2 GiB in one call |
| 2 | Render output | packages/contracts/src/studio-limits.ts:22 | 512 MB | 32 GiB | Streamed; disk watched while it renders |
| 2 | File opened in an editor | packages/contracts/src/media.ts:56 | 256 MB | 1 GiB | Held whole in server and editor page |
| 2 | JSON document | apps/server/src/adapters/media/inspect.ts:9 | 16 MiB | 160 MiB | Parsed whole; 126 MB of JSON parsed in 0.65 s with +344 MB |
| 2 | Render encode time | apps/server/src/adapters/media/engine.ts:171 | 3 min | max(3 min, 20x duration) | Hang guard |
| 3 | Canvas layers | packages/contracts/src/studio-limits.ts:9 | 500 | 5,000 |  |
| 3 | Canvas pages / artboards | packages/contracts/src/studio-limits.ts:10 | 32 / 32 | 320 / 320 |  |
| 3 | Project markers / items / tracks | packages/contracts/src/studio-limits.ts:12 | 500 / 2,000 / 24 | 5,000 / 20,000 / 240 |  |
| 3 | Project text / nodes / depth | packages/contracts/src/studio-limits.ts:15 | 2 MiB / 100,000 / 24 | 32 MiB / 1,000,000 / 240 |  |
| 3 | Render segments | packages/contracts/src/studio-limits.ts:19 | 2,000 | 10,000 (less than tenfold) | Measured 1080p: 5,000 = 62 s, 2.2 GB; 10,000 = 294 s, 4.9 GB; 20,000 was still running when stopped; time grows faster than the segments |
| 3 | Distinct render inputs | packages/contracts/src/studio-limits.ts:21 | 256 | 256 (kept) | Measured 1080p: 256 inputs = 13.9 GB and killed; 7.0 GB with one decoder thread each (now used above 8) |
| 3 | Concat clips | packages/contracts/src/studio-limits.ts:23 | 64 | 256 | Same cost per clip as a render input |
| 3 | Id batch | packages/contracts/src/studio-limits.ts:29 | 256 | 10,000 |  |
| 3 | Craft step / job output | packages/contracts/src/studio-limits.ts:30 | 4 / 16 KiB | 40 / 160 KiB |  |
| 3 | Craft step parameters | packages/contracts/src/studio-limits.ts:33 | 16 KiB | 120 KiB (less than tenfold) | Some engines take it as one argument; Linux refuses 131,072 bytes (E2BIG) |
| 3 | Craft job parameters | packages/contracts/src/studio-limits.ts:35 | 32 KiB | 512 KiB | macOS command line is 1 MiB |
| 3 | JSON request body | packages/contracts/src/studio-limits.ts:36 | 4 MiB | 40 MiB |  |
| 3 | Undo history storage (canvas / project) | features/canvas/src/adapters/sql/history-codec.ts:14 | 12 MB / 4 MB | 128 MB / 128 MB | Needed for tenfold documents to keep undo |
| 4 | Commands per Craft job | packages/contracts/src/editor-document.ts:29 | 8 | no count (parameter budget only) |  |
| 4 | Waiting jobs per module | packages/craft/src/job.ts:31 | 8 | no cap | Finished records kept: 64 -> 640 |
| 4 | Inspections at once | packages/craft/src/document.ts:177 | 2, a third refused | 2 run, the rest wait | Each is an engine process |
| 4 | Output files per job | apps/server/src/adapters/craft/document.ts:97 | 64 | 640 |  |
| 4 | Linked assets | packages/craft/src/document.ts:145 | 100 | 1,000 |  |
| 4 | Size / scale / depth in parameters | packages/craft/src/hygiene.ts:22 | 16,384 / 2,000 / 8 | 163,840 / 20,000 / 80 | PhotoCraft: 16384² = 3.2 GB; 32768² = 12.3 GB over 45 s; 65536² fails at once |
| 4 | Job / editor-run time | apps/server/src/adapters/craft/headless.ts:32 | 3 min fixed | 3 min + 60 s per command | Hang guard |
| 5 | Video job queue | features/video/src/runner.ts:84 | 8 | no cap |  |
| 5 | Staged uploads | apps/server/src/adapters/media/files.ts:182 | 12 | no cap | Bounded by disk |
| 5 | Waiting approvals | apps/server/src/approvals.ts:92 | 20 of each kind | no cap | Cards still expire and still need the owner |
| 6 | Chat attachments | packages/contracts/src/agent.ts:33 | 10 files of 100 MiB, 100 MiB together | 1,000 files of 16 GiB, 64 GiB together |  |
| 6 | Selected ids in page context | packages/contracts/src/agent.ts:82 | 100 | no cap |  |
| 6 | Voice recording | apps/server/src/adapters/voice/local.ts:22 | 12 s, 2 MB | server 120 s, 24 MiB; browser 60 s | Jini's capture stops at a fixed 60 s (spec noted in development/jini-requests.md) |
| 6 | OpenCode models | packages/chat-agent/src/agents.ts:45 | subq/ only, no typed model | every listed model and typed ids | Default unchanged |
| 7 | Artboard side | packages/contracts/src/canvas.ts:17 | 4,096 px | 16,384 px (4x, less than tenfold) | Chromium canvas maximum; sharp drew 16384² in 1.1 s |
| 7 | Canvas text | packages/contracts/src/canvas.ts:19 | 1,000 | 100,000 |  |
| 7 | Pen anchors / ink points | packages/contracts/src/canvas.ts:20 | 256 / 2,048 | 2,560 / 20,480 | Path data 32,768 -> 1,000,000 characters |
| 7 | Undo steps (canvas, project) | features/canvas/src/history.ts:7 | 50 | 500 |  |
| 7 | Edits in a batch | features/canvas/src/editor/tools.ts:21 | 50 | 500 |  |
| 7 | Embedded pictures in an export | apps/server/src/adapters/canvas/renderer.ts:7 | 32 MB, pictures shrunk to 2048 px | 400 M characters, kept at artboard size | libxml's 10 MB per attribute now lifted |
| 7 | Picture side / pixels | packages/contracts/src/craft.ts:5 | 8,192 px / 32 MP | 16,384 px / 268 MP (2x, less than tenfold) | Chromium canvas maximum; PhotoCraft needs 3 GB of a 4 GB job budget |
| 7 | Brand logos / colours / fonts | packages/contracts/src/brand.ts:8 | 24 | 240 |  |
| 7 | Font outlines per layer / artboard | packages/contracts/src/fonts.ts:22 | 300,000 / 12 M | 60 M / 120 M | 10,439 characters of DejaVu Sans = 4.8 M |
| 7 | Silence ranges | apps/server/src/adapters/media/silence.ts:48 | 500, 25 s | 5,000, 10 min |  |
| + | Reply time / events / bytes | features/chat/src/run.ts:42 | 5 min / 2,048 / 512 KB | 50 min / 200,000 / 64 MB |  |
| + | Message / history for a new session | packages/contracts/src/agent.ts:88 | 8,000 / 12,000 chars, 24 rows | 100,000 / 120,000, 240 rows | Chat title 50 -> 500 |
| + | SVG import | packages/vector-paper/src/svg.ts:126 | 96 KB, 100 elements, 24 deep | 1 MB, 5,000, 249 | Canvas group depth 25 -> 250 |
| + | Captions | packages/contracts/src/captions.ts:9 | 500 cues, 1,000 chars, 48 KiB | 5,000, 10,000, 1 MiB |  |
| + | Project file import | apps/server/src/adapters/filmcraft/projects.ts:14 | 96 KiB | 32 MiB |  |
| + | Font file | packages/contracts/src/fonts.ts:24 | 32 MiB | 256 MiB |  |
| + | Frame rate | features/project/src/timeline/shape.ts:33 | 120 | 1,000 |  |
| + | Export scale (FigCraft, VectorCraft) / EffectCraft layers / PDF pages | features/designcraft/contracts.ts:11 | 64 / 64 / 256 | 640 / 640 / 10,000 |  |
| + | Canvas zoom / pan | packages/contracts/src/canvas.ts:28 | 0.25-8 / ±32 | 0.01-80 / ±320 |  |
| + | Second dictation / silence check | apps/server/src/adapters/voice/local.ts:64 | refused as busy | waits its turn |  |

## What stays, and why

| What | Why it stays |
| --- | --- |
| Approval cards, consent and privacy settings, redaction, sign-in / same-origin / token checks, path, link and hidden-character checks, download-redirect and archive-unpacking guards, checksums, Full CLI access | Out of scope by the owner's rule; unchanged |
| Engine sandbox: memory watch (a quarter of RAM, 1.5 to 4 GiB) and 2 GiB of job files | Protection, unchanged. A Craft job on sources over 2 GiB is still refused |
| **OpenCode shows signed in only with a SubQ credential** | It is a sign-in check, so it was left. Someone signed in to another provider only still cannot use OpenCode. **Owner's call** |
| Theme packages: 128 fonts of 8 MB | Fixed inside Jini |
| Browser voice recording stops at 60 s | Fixed inside Jini |
| Engine hang and overflow guards: 3 min per job plus 60 s per command, 60 s per request, 2 MiB per reply line, 8 MiB output | Guards against a stuck or runaway program; a very large single-command job could still hit 3 min |
| Editor page replies of at most 1 MiB | Not changed; a very long editor run with big command replies could reach it |
| Font catalog download sizes | Network download guards |
| Video encode width and height up to 8192 in module tools | Encoder settings, not pictures |
| Name and ID lengths, list page sizes (50 or 100), preview pictures for the model up to 1568 px | Identifiers, paging and model input size |

## Checks on `45fd202`

Every step of `tests.yml` (gates, craft-linux) and `shell-browser.yml`, in order, on Linux with Node 24, none chained.

| Step | Exit | Counts |
| --- | --- | --- |
| pnpm install --frozen-lockfile | 0 | |
| apt-get install ffmpeg | 0 | |
| pnpm build | 0 | |
| jini-host-checks ci-workflow | 0 | ok |
| lint:ox | 0 | |
| lint:hooks | 0 | 45 warnings, 0 new |
| lint:es | 0 | 0 errors, 2 file-length warnings in test files that were already over 500 lines |
| boundaries | 0 | passed |
| typecheck:node | 0 | |
| typecheck:dom | 0 | |
| parity | 0 | 125 operations, 241 controls |
| i18n-check | 0 | 813 labels |
| test | **1** | 1612 tests: 1608 passed, 2 failed, 2 skipped (need macOS) |
| metrics | 0 | |
| emit:node | 0 | |
| emit:dom | 0 | |
| apt-get install bubblewrap | 0 | |
| craft launcher and adversary build | 0 | |
| craft-linux tests | 0 | 20 of 20 |
| pnpm build (shell-browser job) | 0 | |
| test:shell-browser | **1** | 5 tests, 5 failed |
| test:shell-sweep | 0 | 1 of 1 |

### Failures, all the same on the base commit `692edc1`

- `chat-opencode` "opencode with Full CLI access off refuses to run even when signed in to SubQ".
- `cli-failure` "Codex usage limits in structured errors preserve the reset time": a digit of the reset time is redacted as a secret on this machine.
- `test:shell-browser`: the menu row differs from the approved pictures by the same amounts on both (dark 1440 4.34%, dark 900 7.07%, light 1440 4.40%, light 900 7.15%), probably this machine's fonts.

### Not run

- `playwright-core install --with-deps chromium`: this machine forbids it; its preinstalled Chromium was used.
- The two macOS Seatbelt tests, and anything needing macOS (speech recognition, the desktop app).
- Uploads, the pull request body check and `renew:shell-pictures` (GitHub only).

## In the built app (Chromium, throwaway data folder)

| What | Result |
| --- | --- |
| 303 MB 1080p MP4 imported through the Library page | 2.1 s; server peak about 200 MB |
| Played and sought to 100 s | played; 120 s duration, 1920 wide |
| Trim 30 s | 9.8 s |
| Render a 60 s timeline at 720p | 10.1 s; FFmpeg peak about 190 MB |
| Transcode the whole 120 s | 39.5 s; FFmpeg peak about 300 MB |
| 8000 × 8000 artboard with a 10,439-character paragraph and an 8000 px picture | drawn on the Canvas page; PNG export 11.6 s, server peak 1.0 GB |
| The same with the paragraph outlined in DejaVu Sans | PNG export 32 s, server peak 1.4 GB |
| 2000 layers added (4 batches), opened, edited, undone, exported | add 1.9 s, open about 1 s after a fixed 1.5 s wait, edit 0.8 s, undo 0.9 s, export 0.6 s; page JS heap about 150 MB, server about 1.0 GB |
| Two chats replying at once (scripted CLI) | both replied; stopping the second ended only its CLI process, the first kept running and stopped on its own Stop |

The 100,000-character outlined paragraph the text limit allows was not tried; from the timings above expect minutes, not seconds. The video, canvas and layer timings were taken before the last four small commits (shared-stream abort, outline budget, lint fixes, tool descriptions).

## Behaviour changes worth knowing

- With several chats replying, the first reply has its own connection and the rest share one, because a browser allows only about six per address.
- A chat that is replying stays loaded while another is shown, with an "Also replying" line that leads back.
- History written by the new version can hold 500 undo steps, which the old version would refuse to read. Files saved by the current version open in the new one.

## Old tests changed

Only where they asserted an old limit (or, for `cli`, `voice` and inspection queues, the old refusal). Each commit message on the fix branch names them.
