# Merged Savant PR audit

Reviewed the 12 merge diffs against main at `99546d0fd3c2`. Locations refer to that revision. Findings follow the feature that owns the behavior, including code moved or changed after merge. For #90 the review focused on product code and excluded generated and vendored files.

| PR | Verdict | Critical | High | Medium | Low |
|---|---|---:|---:|---:|---:|
| #15 PhotoCraft | fix | 0 | 0 | 3 | 1 |
| #16 Chat continuity | fix | 0 | 0 | 2 | 2 |
| #19 SQLite trace | fix | 0 | 0 | 1 | 2 |
| #57 Desktop quit | keep | 0 | 0 | 0 | 0 |
| #58 Craft overrides | keep | 0 | 0 | 0 | 0 |
| #59 Manifest counts | keep | 0 | 0 | 0 | 0 |
| #60 Modules menu | fix | 0 | 0 | 2 | 1 |
| #61 SVG export | fix | 0 | 0 | 2 | 1 |
| #62 Magic resize | fix | 0 | 0 | 1 | 1 |
| #63 Video presets | fix | 0 | 0 | 1 | 0 |
| #64 Jini pins | keep | 0 | 0 | 0 | 0 |
| #90 Savant intake | fix | 0 | 0 | 4 | 3 |
| **Total** | **27 findings** | 0 | 0 | 16 | 11 |

Static review only. No tests, builds, type checks or lint ran. The syntax review counted physical function spans, formal parameters and cyclomatic decisions separately for nested functions. No confirmed function exceeded 50 lines, three parameters or cyclomatic complexity 10 in the reviewed files. The test issue below concerns a missing assertion on the promised behavior.

Jini comparisons use the [capability guide and Looking for X? table](https://github.com/AINSEP/jini/blob/main/CAPABILITIES.md) and upstream exports. Installed packages lag the lockfile. Upstream main and registry metadata also differ for some entry points. Confirm published support before migration and request missing ports upstream. The estimates below include tests and assume the necessary Jini release is available.

## #15 PhotoCraft (`7571e2aff2`)

- **15.1 · medium** `features/photocraft/ui/EditForms.tsx:20` — The size in the React key remounts both forms (also line 24). With the engine already ready, type a crop offset while an older photo’s probe still says 40×30. A delayed 30×40 inspection closes the form and discards that offset. Track dirty fields per asset, update untouched defaults and validate edits against the measured size.
- **15.2 · medium** `features/photocraft/ui/EditForms.tsx:45` — The shared numeric field caps source coordinates at the 8,192 output limit and permits zero crop spans at line 22. A 10,000×1,000 panorama passes the source pixel gate in `apps/server/src/adapters/photocraft/files.ts:26`, yet the browser blocks a 500×500 crop starting at x=9,000. Set offset maxima from the oriented source and require positive spans bounded by remaining pixels and output limits.
- **15.3 · medium** `apps/server/src/adapters/craft/guards.ts:84` — Abort clears the interval at line 95 but leaves the current census child alive. If the helper stalls, every cancelled job can leave a process and pipes behind. Own the active child, enforce a sampling deadline, stop it on abort and settle error/close once.
- **15.4 · low** `apps/server/src/adapters/craft/guards.ts:111` — The custom process tree calculation and confinement wrapper (`apps/server/src/adapters/craft/confined.ts:50`) duplicate Jini’s diagnostics and platform sandbox. A census over one million characters loses the first rows at line 86. Losing the root disables that sample. Use the shared census and `selectProcessTree`/`aggregateProcessMemory` or `@jini-ai/platform/sandbox` with explicit incomplete-sample handling. Preserve the macOS footprint check.

## #16 Chat continuity (`9efaf00499`)

- **16.1 · medium** `features/chat/src/service.ts:184` — An oversized newest row keeps its prefix. A reply with 60 long results exceeds the 12,000-character history budget and loses the final result while the marker claims earlier context was omitted. Fit recent complete call/result pairs first and annotate partial pairs.
- **16.2 · low** `features/chat/src/service.ts:176` — UTF-16 slicing can split a character. A tool result with 199 ASCII characters followed by an emoji leaves a lone high surrogate before the ellipsis. Use a surrogate-safe cut for all projection limits, including the final budget at line 184.
- **16.3 · medium** `features/chat/src/service.ts:219` — The refusal branch drops the code. An empty assistant reply creates an unavailable refusal at line 114, but `apps/server/src/http/chat.ts:34` sends only a message. Carry the stable code through the terminal frame and transport, keeping incident references for unexpected errors.
- **16.4 · low** `features/chat/tests/service.test.ts:72` — The result-preservation assertion accepts both IDs from the two calls and the word “failed” alone. Replacing every failed result body with an empty string would still pass. Assert the correlated result line with its body and a distinct successful result.

## #19 SQLite trace (`9a71ddd438`)

- **19.1 · medium** `packages/trace-sqlite/src/sql/open.ts:13` — If SQLite opens but enabling WAL throws, for example on a non-database file, no close callback reaches the caller. Close the handle on setup failure and preserve the original error.
- **19.2 · low** `packages/chat-agent/src/worker.ts:22` — A failed trace open resolves to undefined and the memo at line 62 retains it. A temporary startup fault leaves all later turns in that worker untraced. Clear failed attempts, bound retries and retain a single successful lease.
- **19.3 · low** `packages/trace-sqlite/src/load.ts:22` — Local plugin verification and dual-provider startup at `packages/trace-sqlite/src/index.ts:14` overlap Jini’s `@jini-ai/provider-plugins/observability-sqlite-trace/load`. A packaging change away from the hard-coded entry at line 13 would break this loader independently. Delegate to `openSqliteTrace` once published with the required ports and keep Sanaa settings and error mapping.

## #57 Desktop quit (`6fcba2c43b`)

`apps/desktop/src/lifecycle.ts:11` checks both exit indicators before registering a close listener. The killed and live child cases exercise the quit decision and ordering in `apps/desktop/tests/desktop.test.ts:54` and line 66.

## #58 Craft overrides (`ce41dd33d5`)

`apps/desktop/src/server-child.ts:49` and `apps/server/src/main.ts:25` share the 13-entry list at `packages/contracts/src/craft.ts:25`. Blank values become absent in the server and the desktop still forwards only listed overrides.

## #59 Manifest counts (`03d43c99c9`)

`packages/contracts/src/modules.ts:21` removes count caps and retains namespace validation. The activation case in `apps/server/tests/modules.test.ts:65` checks registrations, route and slot counts and a real dispatch.

## #60 Modules menu (`076e50085b`)

- **60.1 · medium** `apps/studio/src/pages/ModulesPage.tsx:44` — A failed initial fetch becomes an empty catalog, and a failed refresh at line 35 becomes indefinite loading in `apps/studio/src/shell/ModulesMenu.tsx:143`. A server outage therefore looks like an empty build or a pending request. Represent failures explicitly with a code, retry action and last known items.
- **60.2 · medium** `apps/studio/src/pages/ModulesPage.tsx:124` — Each progress update replaces items at line 76 and reruns hash focus at line 127. Following a module link and tabbing to Cancel during a download moves focus back to the row on the next tick. Focus once per navigation when the target exists.
- **60.3 · low** `apps/studio/src/shell/ModulesMenu.tsx:99` — On ArrowDown the only mounted menu item during loading is Manage modules at line 146. The focus effect never reruns when results arrive. Enter can therefore navigate to the footer instead of the first module. Defer initial focus until rows resolve, preserving explicit user focus changes and ArrowUp intent.

## #61 SVG export (`90307caa5e`)

- **61.1 · medium** `apps/server/src/adapters/canvas/renderer.ts:63` — The Library probes auto-oriented dimensions (`apps/server/src/adapters/media/files.ts:24`), but the Sharp pipeline converts raw pixels to PNG without applying orientation. An EXIF orientation 6 JPEG exports sideways and stretches into the portrait box. Auto-orient before resizing and encoding.
- **61.2 · medium** `features/canvas/src/svg.ts:66` — Fallback text escapes markup but accepts XML-forbidden control characters through `packages/contracts/src/canvas.ts:29`. A pasted U+000B yields malformed SVG. The root probe at `apps/server/src/adapters/media/svg.ts:12` stops before the text. Reject invalid XML characters with a specific invalid_input refusal before publication.
- **61.3 · low** `features/canvas/src/svg.ts:66` — SVG’s default whitespace handling collapses runs of spaces. A label containing two spaces between words renders with one in the fallback text path. Preserve whitespace explicitly and define line layout for multiline labels.

## #62 Magic resize (`fe747f43b6`)

- **62.1 · medium** `features/canvas/src/resize.ts:113` — Independent edge pinning breaks grouped artwork. On a 100×100 source, group two 10 px shapes at y=0 and y=10. Copy to 100×200. The first stays at zero and the second moves to 60 by lines 19–21. The group renderer at `features/canvas/src/svg.ts:32` does not restore their spacing. Apply one transform to the group and its descendants by default.
- **62.2 · low** `features/canvas/src/resize.ts:114` — A valid 160-character source label consumes the whole name budget, so every preset copy has the original name. Reserve room for the preset suffix and truncate the stem at a Unicode boundary.

## #63 Video presets (`aa81e08ef2`)

- **63.1 · medium** `apps/server/src/adapters/media/arguments.ts:64` — The fit calculation uses stored dimensions and then resets sample aspect ratio to one. A 720×576 source with 16:15 samples should display at 4:3. The 1080 square preset fits it as 5:4 instead. Fit using display aspect ratio, round to encoder-compatible dimensions, then pad and emit square pixels.

## #64 Jini pins (`08935a3690`)

The historical version has been superseded. Current direct Jini dependencies match the exact workspace overrides and lockfile entries. `apps/server/src/errors.ts:17` now reads the installed core version. No runtime compatibility conclusion follows from the pin comparison.

## #90 Savant intake (`bc2b20d5b6`)

- **90.1 · medium** `packages/chat-agent/src/native-events.ts:57` — Incomplete secret redaction in streamed chat text.
- **90.2 · medium** `apps/studio/src/shared/job-events.ts:17` — An abort during fetch or the body read at line 64 rejects instead of returning false as documented. A network reset also bypasses the backoff at line 22. Handle abort explicitly, retry transient transport failures with bounded delays and surface malformed streams separately.
- **90.3 · medium** `apps/studio/src/shared/job-events.ts:87` — A refused stream returns false at line 18 without refreshing or notifying the module. If a job disappears after reconnect, the panel can show running indefinitely. Distinguish refusal from cancellation and reconcile the last known job or show a coded failure.
- **90.4 · medium** `apps/server/src/http/job-events.ts:31` — The writer ignores backpressure and the timeout does not interrupt the pending get at line 36. A stalled reader can accumulate queued updates and a stuck lookup keeps the response open beyond one minute. Use Jini HTTP kit’s `createSseChannel` for bounded delivery and propagate disconnect and deadline cancellation to the lookup.
- **90.5 · low** `apps/studio/src/shared/api.ts:55` — Malformed success and non-envelope failure responses at line 61 throw uncoded errors. A non-JSON 502 loses the HTTP status and looks like a file format problem. Return distinct coded protocol and transport failures with actionable text and keep valid incident IDs.
- **90.6 · low** `apps/studio/src/shared/assistant-voice.tsx:37` — A recording exceeding 12 seconds gets the same unavailable message as a malformed transcript at line 48. The parser at line 62 also discards server codes. Report the duration limit with a shorter-recording action and carry typed failures through transcription.
- **90.7 · low** `apps/server/src/adapters/process.ts:60` — The local runner repeats `@jini-ai/platform/process` supervision, limits and termination. A successful leader can leave a descendant that closes its pipes running because line 86 only cleans stopped or late-draining groups. Move generic execution to Jini, verify clean-exit tree ownership and request missing lifecycle support upstream before retiring the adapter.

## Sol fix jobs

Each budget counts additions and deletions together. File lists include proposed test files.

### `fix/savant-crop-1219`

- Covers 15.1, 15.2 within 230 changed lines.
- Files include `features/photocraft/ui/EditForms.tsx`, `features/photocraft/ui/hooks.ts`, `features/photocraft/tests/adjust-panel.test.ts`.
- Acceptance — Delayed inspection updates untouched fields, preserves entered offsets and resets on asset switch. A panorama crop past pixel 8,192 submits. Zero spans do not.

### `fix/savant-census-1219`

- Covers 15.3, 15.4 within 430 changed lines.
- Files include `apps/server/src/adapters/craft/guards.ts`, `apps/server/src/adapters/craft/confined.ts`, `apps/server/tests/photocraft-sandbox.test.ts`.
- Acceptance — Cancellation reaps a stalled sampler once. A large unordered census includes grandchildren or reports incomplete data. Footprint and tree enforcement remain independent.

### `fix/savant-history-1219`

- Covers 16.1, 16.2, 16.4 within 280 changed lines.
- Files include `features/chat/src/service.ts`, `features/chat/tests/service.test.ts`.
- Acceptance — A 60-result turn retains the last correlated result within budget. Emoji at each cut stay intact. Failed and successful bodies remain distinguishable.

### `fix/savant-chat-errors-1219`

- Covers 16.3 within 260 changed lines.
- Files include `features/chat/src/service.ts`, `features/chat/src/run.ts`, `apps/server/src/http/chat.ts`, `apps/studio/src/shared/chat-transport.ts`, `apps/server/tests/chat.test.ts`.
- Acceptance — An empty reply delivers its refusal code and useful text. Unexpected failures retain the same reference in history and stream. Cancellation stays separate.

### `fix/savant-trace-open-1219`

- Covers 19.1, 19.2 within 220 changed lines.
- Files include `packages/trace-sqlite/src/sql/open.ts`, `packages/chat-agent/src/worker.ts`, `packages/trace-sqlite/tests/trace.test.ts`, `packages/chat-agent/tests/trace.test.ts`.
- Acceptance — Failed WAL setup closes once. A transient open failure can recover on a later turn. Concurrent callers share initialization and shutdown releases one lease.

### `fix/savant-trace-provider-1219`

- Covers 19.3 within 470 changed lines.
- Files include `packages/trace-sqlite/src/load.ts`, `packages/trace-sqlite/src/index.ts`, `packages/trace-sqlite/tests/trace.test.ts`.
- Acceptance — The published loader verifies the manifest, opens both providers on one file and disposes partially started providers. An unset path opens nothing.

### `fix/savant-modules-1219`

- Covers 60.1, 60.2, 60.3 within 350 changed lines.
- Files include `apps/studio/src/pages/ModulesPage.tsx`, `apps/studio/src/shell/ModulesMenu.tsx`, `apps/studio/tests/shell.test.ts`.
- Acceptance — Failure, empty, loading and retry render distinctly. Delayed ArrowDown and ArrowUp reach opposite ends. Progress never steals focus from Cancel.

### `fix/savant-svg-1219`

- Covers 61.1, 61.2, 61.3 within 280 changed lines.
- Files include `apps/server/src/adapters/canvas/renderer.ts`, `features/canvas/src/svg.ts`, `apps/server/tests/canvas-media.test.ts`.
- Acceptance — Embedded pixels match a rotated portrait fixture. Invalid XML text fails before publication. Repeated spaces and line breaks survive rendering.

### `fix/savant-resize-1219`

- Covers 62.1, 62.2 within 310 changed lines.
- Files include `features/canvas/src/resize.ts`, `features/canvas/tests/resize.test.ts`.
- Acceptance — Grouped and nested shapes keep relative spacing across aspect changes. A long emoji name retains its suffix within 160 units. One undo removes only the copy.

### `fix/savant-presets-1219`

- Covers 63.1 within 190 changed lines.
- Files include `apps/server/src/adapters/media/arguments.ts`, `apps/server/tests/media-arguments.test.ts`.
- Acceptance — A 720×576 clip with 16:15 samples displays as 4:3 in all three outputs. Verify decoded content bounds, square samples and padding. Default transcode stays unchanged.

### `fix/savant-native-1219`

- Covers 90.1 within 220 changed lines.
- Files include `packages/chat-agent/src/native-events.ts`, `packages/chat-agent/tests/native-events.test.ts`.
- Acceptance — Private regression case 90.1 passes. Existing event ordering and Unicode tests remain green.

### `fix/savant-job-client-1219`

- Covers 90.2, 90.3 within 260 changed lines.
- Files include `apps/studio/src/shared/job-events.ts`, `apps/studio/tests/job-events.test.ts`.
- Acceptance — Abort during fetch, body read and delay stops quietly. Transient resets back off. A refusal refreshes once and a terminal event stops reconnection.

### `fix/savant-job-server-1219`

- Covers 90.4 within 290 changed lines.
- Files include `apps/server/src/http/job-events.ts`, `apps/server/src/http/router.ts`, `apps/server/tests/job-events.test.ts`.
- Acceptance — A stalled reader cannot grow the queue. Disconnect and deadline interrupt pending work. A final event is delivered once.

### `fix/savant-client-errors-1219`

- Covers 90.5, 90.6 within 220 changed lines.
- Files include `apps/studio/src/shared/api.ts`, `apps/studio/src/shared/assistant-voice.tsx`, `apps/studio/tests/api.test.ts`.
- Acceptance — Malformed upload success differs from a gateway error. Server codes and incident IDs survive. Overlong speech suggests a shorter recording.

### `fix/savant-runner-1219`

- Covers 90.7 within 480 changed lines.
- Files include `apps/server/src/adapters/process.ts`, `apps/server/tests/process.test.ts`.
- Acceptance — On POSIX, no owned descendant survives a clean leader exit, cancellation or timeout. Streaming, byte limits, interactive input and callback failure cleanup remain intact.
