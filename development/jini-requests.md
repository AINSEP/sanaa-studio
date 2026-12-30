# Jini integration requests

Jini dependencies resolve from npm at 0.7.63. Sketch now consumes the published `@jini-ai/canvas/adapters/excalidraw` binding. The older entries describe decisions made before that migration. No linked or modified checkout is required.

| Gap or integration edge | Phase 1 decision |
| --- | --- |
| Canvas editor is not available in 0.7.7 | Keep an injectable SVG Studio view and a separate sharp export port. Remove the interim UI when the published canvas package can represent the same document and tool contract. |
| The FFmpeg plugin in 0.7.62 exposes `buildVideoTranscodeArgs` and `createFfmpegMediaTranscoder`, including staged files and an injectable process runner, but the MP4 builder hardcodes its encoder and the adapter exposes neither per-job encoder selection nor progress callbacks to its callers. | Request a file-based transcode API that takes an explicit supported encoder and reports progress while preserving host-provided executable discovery, cancellation and staged publication. Studio's existing `MediaEngine` continues to expose progress, trim, poster and concat through its tools and API. |
| Published FFmpeg plugin manifest has no loadable guidance skill or pinned installer feed | Load the published manifest unchanged and add a local guidance overlay through `load_agent_plugin`. Request upstream plugin guidance and platform artifact manifests with license, version and checksums. No source URL or package was guessed. |
| Jini's SQLite kernel and catalog take a better-sqlite3-shaped client, with no built-in `node:sqlite` driver for this pairing in 0.7.7 | Use a small app-owned compatibility adapter so the same server bundle runs under Node and Electron without a second native SQLite ABI. Remove it when the published kernel and catalog support Node's driver directly. |
| Domain registration validation does not own this app's caller × risk approval exchange, dispatcher, or UI control parity | Reuse `assertToolIsWirable` and the FTS catalog. Keep approval authority, API transports and UI checks in the app. A reusable owner/agent approval adapter and control-to-variant gate would reduce host code. |
| The chat transport is available, but host-side model provisioning, durable run storage and watch-mode approval/resume are not integrated in this scaffold | Use Jini's ChatPane, fetch/SSE and WebMCP primitives. The local console uses MCP and holds no model keys. Browser model control is available only on platforms that expose WebMCP. The local model host, watch bindings, richer dock integration and multi-tab context are future Sanaa wiring, not claims of missing stock controls. |
| Desktop memory support exposes a private sampler and resource views but does not provide one command for the app's process and job ownership model | Use Jini process inventory and private sampling. The app owns process grouping, CPU warnings and the shared read tool. Treat RSS totals as estimates because shared memory can be counted more than once. |
| ChatPane imports browser model-selection helpers from an optional peer | Declare the published agent-runtime peer explicitly in Studio so production bundlers can resolve it. No native CLI runtime is loaded in the browser. |
| Jini UI, agentic and chat peers expect Zod 3 while the app schemas use Zod 4 | Resolved in 0.7.46 and verified in 0.7.47. The published packages take Zod 4, so the pnpm hook is gone. |
| Node MCP request bridge | Resolved in 0.7.48. Studio mounts Jini's Node listener, which bounds the body, takes Studio's refusal words and keeps the disconnect signal after garbage collection. |

The shims in this repository are original app code, not copies of another product's implementation. FFmpeg, SQLite and SVG rendering remain replaceable at their ports.

## Phase 2a

| Gap or integration edge | Decision |
| --- | --- |
| The fetch/SSE chat adapter's default mapper only handles text, errors, end, and directives | Keep the published transport and add one host-validated tool event frame. Jini 0.7.48 can map `tool_use` and `tool_result` frames; Studio's frame also carries usage and model events, which that mapper drops, so Studio keeps its own. The transport does not reconnect a live host run. |
| SQLite chat history's indexed tail reader omits provider, run ID, and run status. The full message API loads the entire conversation, while the cursor API starts at the oldest row. | Use Jini's owner-scoped SQLite store for transcript writes and a bounded, owner-scoped SQL tail projection for the dock and cold-start prompt. Request an indexed tail API with optional run and provider fields. 0.7.48 adds `recentMessages`, which reads across all of the owner's conversations; Studio needs it narrowed to one conversation. |
| Generic CLI auth probes do not distinguish subscription sign-in from API-key auth | Reuse the Jini definitions' auth-probe argv and project only subscription-specific outcomes. Request an auth-method field in the public CLI inventory that carries neither raw output nor credentials. |
| Gemini CLI is not a registered Jini 0.7.7 runtime, and Google stopped serving individual subscriptions on that CLI | Report install presence separately from support. No legacy runtime, API-key fallback, or automatic migration is shipped. Any successor with run-scoped MCP needs an explicit product decision and a verified public adapter. |
| The published icon loader emits its stylesheet as a URL asset, and Vite does not include the relative font referenced inside it | Emit the already-published font into the Studio bundle at the name expected by the stylesheet. Request a bundler-safe font URL export or an asset entry that packages both files together. |
| A run-scoped MCP call can be held open for an approval, but the Jini pane cannot bind the app's existing dispatcher tickets directly | Use the tool renderer registry for interactive cards and keep ticket binding and exact replay in Studio. Request a first-party chat approval transport that can bind a host-owned exchange and preserve a historical receipt. 0.7.48's `describeApproval` returns a finished summary string; Studio's card needs a translatable template with its values boxed separately and a flag that the summary is complete. |

Jini 0.7.7 provides app-owned Codex rollouts and an isolated SQLite index through `createAgentRuntimeBindings({ runtime }, { codexSessionStoreDir })`. Studio uses that published seam with no wrapper or patched Jini files.

## Phase 2b

- Move Sanaa's Sketch implementation to `@jini-ai/canvas/adapters/excalidraw` when Jini 0.7.8 ships and the published adapter passes Sanaa's canvas conformance suite. Until then Sanaa pins the same upstream `@excalidraw/excalidraw@0.18.1`. The direct adapter projects stable document IDs, uses the local font assets, and translates committed native ink gestures to Sanaa tools. The document and undo history live in Sanaa, not in an Excalidraw scene blob.
- Bring a normalized geometry/gesture port and keyboard, drag, selection, and viewport parity hooks to the published canvas surface. Keep the app's document format and dispatcher wiring app-owned.

## Phase 2c

- No new Jini integration blocker. Workspace brand and font records, catalog and license policy, and OpenType geometry stay app-owned. Deletion reuses Studio's existing dispatcher and review flow with an explicit always-review policy.

## Phase 3

- **Sketch host port.** `@jini-ai/canvas/sketch-editor` owns an Excalidraw scene and exposes scene-change and save callbacks. Its stock `SketchEditor` does not expose authoritative element/selection/viewport updates, a finished-gesture callback with start/end data, or switches to hand all keyboard, native history and context-menu actions to a host dispatcher. The published `realSketchEditorEngine.Excalidraw` provides the imperative API and pointer/scroll callbacks, so Sanaa now uses it for rendering. The local `packages/canvas-sketch` shim only binds the Sanaa document, app-owned commands, asset resolution and normalized ink/pose projection to it. The public adapter does not export `convertToExcalidrawElements` or `CaptureUpdateAction`; those two helpers and native element types still come from the exact peer `@excalidraw/excalidraw@0.18.1`.
- **Different document contracts.** `createExcalidrawBoardScene` implements Jini’s saved Board scene/file contract, not stable host layer IDs and normalized artboard geometry. `@jini-ai/canvas/views` edits A2UI component trees with its own optimistic page-store port. It is not an image-artboard renderer and cannot replace the Konva Design view. Keep Sanaa’s document, monotonic revisions, history, media links and policy app-owned.
- **Removal trigger and provenance.** Request a controlled sketch surface that takes a host projection, emits committed typed gestures including selection and camera, exposes needed element/file helpers, and can suppress its own action surfaces. Remove the shim once that surface can pass Sanaa’s shared `CanvasEngine` suite and native gesture checks. The shim is original Sanaa code. The published Jini package is Apache-2.0 and Excalidraw is MIT.
- **Install.** Frozen pnpm install succeeded. Excalidraw 0.18.1’s Radix descendants still warn about React 19 peer ranges. No Radix override or additional workaround was needed.

## Studio assistant shell

- **Publish a small, slot-based dock header.** In 0.7.8, the public binding and pane take admin permissions, plugin cleanup, runtime settings, skill install and other CMS-oriented ports. The stock header renders a switcher and gear and has no direct New chat, Expand or Close slots. Studio uses the published layout and theme CSS, `ConversationTitle` and `ConversationList`, with a thin host row for placement and the missing actions. Request a dock chrome binding that has no admin state dependency and supports injected icon actions. 0.7.48's `ChatDockHeader` covers the bar, but Studio's row also needs New chat disabled while a reply is running, Close hidden on wide windows, and its own labels, icons and order.
- **Make fetch/SSE settlement unambiguous.** Resolved in 0.7.48. Studio reads the one typed outcome from `onSettled` and delivers the pane's callbacks from it. The host still binds the run ID up front so Stop addresses the same server run.
- **Keep retired rows in the runtime picker.** Resolved in 0.7.49. The agents and rescan routes keep rows with `retiredReason`, which the picker displays as disabled. Studio now marks the row in the runtime inventory.
- **Bridge neutral chat actions separately from accent ink.** The 0.7.8 fallback maps chat strong text to accent ink. Studio maps chat strong text back to neutral foreground in the host stylesheet. The Send button half is resolved in 0.7.48: Studio sets `--jini-chat-send-fill` and `--jini-chat-send-ink`. Still open: separate text and interactive accent inputs, and a hover token for Send, which Studio sets with its own rule.
- **Accept errors from another window in the window reporter.** The editors run in same-origin frames, whose errors are not `instanceof Error` in Studio's window, so their message and stack are lost, and a Rust panic's text reaches only the frame's `console.error`. Request the reporter accept both. The fix is assigned for 0.7.50; Studio then drops its copy in `apps/studio/src/editor-frame/crashes/`.

## Portable tabs and built-in appearance

- Jini 0.7.8 `TabBar` supports icons, counts and roving keyboard focus, but does not expose tab IDs, `aria-controls` or a panel slot. Export those associations so hosts can connect panels without wrapping the keyboard primitives. Studio renders the associated tabs and panels using the published keyboard rules for its horizontal tab strips.
- Expose composable Appearance sections and an early browser boot helper for multiple validated, host-scoped themes. Studio keeps its local preferences and one optional WOFF2-only import in browser storage. It reuses the validator, token parser, accent contrast helper and fallback bridge without installing a second appearance service. 0.7.61 adds `@jini-ai/theming/browser`, whose `startAppearance` follows Jini's appearance-service state; it does not read Studio's local preference and imported theme.

## Full CLI access

- **Let the `shell` capability cover every Claude command tool.** In 0.7.48 `nativeCapabilities.shell: false` denies `Bash`, `BashOutput` and `KillShell`, while `PowerShell`, `Monitor` and `REPL` are only denied by the MCP-only presets. Studio adds those three to `disallowedTools` when Terminal commands is off.
- **Accept single abilities off for OpenCode, or say which can be.** `planRun` asks for consent whenever any native ability is off for a runtime without per-tool denies, so Studio refuses such a turn with its own message.

## Studio page controls

- **Support native form fields in compact host layouts.** Let TextField, TextArea and Select opt into native form names, uncontrolled initial values, and standard validation attributes, and let Select preserve a visually hidden accessible label and platform arrow. Studio's file, colour, range, multi-select and form-submitted controls still need their native input contracts.

- Voice capture length: `createPcmVoiceSource` stops recording at a fixed 60 seconds (`DEFAULT_DURATION_MS`). Spec: accept a `maxDurationMs` option.

## Image metadata

- **Match Studio's lossless EXIF filing.** Let hosts set the existing image byte budget and allow tags by EXIF directory. Studio keeps Artist and Copyright in IFD0 and retains Interop fields whose numeric IDs overlap GPS tags. Drop unreadable EXIF and continue saving when the picture container can be scrubbed safely. 0.7.62 `@jini-ai/file-processor` accepts `allowedExifTags` per directory with a 256 MiB limit; moving Studio's scrubbers to it is still to do.

- **Discard corrupt ancillary PNG metadata before validating the retained picture.** In 0.7.62 both the lossless scrubber and leftover checker reject a PNG with a bad CRC in a removable text chunk. Studio safely discards that chunk, verifies the remaining metadata and continues filing. Validate retained chunks and their CRCs while allowing removable chunks to be discarded when their boundaries are readable.

## Desktop updates

- Provide a settings row that shows the installed app version, the automatic-update preference, check results and whether a restart is available.
- Provide an opt-in updater policy that installs only after a successful host pre-restart guard and an explicit restart choice.
- Expose the child’s request/reply peer from `createNodeSidecarLauncher().launchIpc()` so the server can call the desktop over its existing private channel.
- Provide installer and signing workflow defaults, with per-platform assets and an update feed restricted to the app’s release tags in a shared GitHub repository.

## Chat redaction and approval cards (0.7.61)

- Revisit the chat redactor with the next Jini release.
- 0.7.62 hides the Approval cards tab while a host connects no store, so Studio needs no wiring. Studio asks for deletes only and offers no category switches.

## Media admission

- **Preserve the full compatible-brand scan and audio frame checks.** Studio uses Jini's PNG, JPEG, GIF and WebP signatures. The 0.7.62 AVIF helper caps compatible-brand inspection at 16 entries, while Studio scans to the box boundary within its upload prefix. Keep the Studio AVIF, HEIC and MP4 routing and the audio frame checks. The Craft header reader still needs GIF and WebP dimensions, PNG dimensions from its existing 24-byte prefix (Jini needs 33 bytes), and a JPEG reader that seeks past segments instead of requiring the frame in the first 256 KiB. Keep the orientation-aware Library probe and its existing pixel budget.
- **Expose a byte-capped Fetch response reader.** Studio's font adapter consumes binary bytes, rejects redirects, preserves caller cancellation and releases its reader on every exit. The platform's capped Fetch reader returns UTF-8 text. The HTTP bridge's binary reader takes a Node stream and requires an independent deadline. Expose a binary reader for a Fetch response with an optional caller signal and a typed overflow outcome.

## Long-running job delivery

- **Provide a shared job follower above SSE framing.** Studio already uses the Jini server SSE channel and client SSE decoder. Keep the host follower until a reusable layer can share one subscription per API instance and job, reconnect with backoff, fall back to an injected status read, reject regressing versions and stop on terminal status or when the last subscriber leaves.

## Engine installation

- **Publish a staged directory with rollback.** Provide same-volume publication with a caller-owned trash directory. Attempt to restore the previous target when the publish rename fails, preserve the original error, and leave old-folder cleanup best effort.
- **Add bounded extraction above the existing lazy ZIP reader.** Require one expected top folder, confine destinations, reject encrypted and non-regular entries and duplicate or case-colliding destinations, cap entry count and actual output bytes, and apply caller-selected executable permissions with cancellation.
- **Extend managed downloads with the pinned engine transfer contract.** The Studio FFmpeg release adapter already uses the managed download helper. Craft engine installation needs the exact pinned byte count enforced before and during the transfer alongside SHA-256 verification, a policy applied to each redirect, and separate connection and read-idle deadlines.

## Child-program confinement

- **Expose OS sandbox policies through the existing process guard port.** Studio already delegates process launch and guard orchestration to Jini. Replacing its OS-policy adapter requires the current macOS read and write scopes and Linux staging-only enforcement, including readiness checks and refusal when a required backend is unavailable. Preserve Studio's per-job readable and writable paths and engine-specific refusal mapping.

## Runtime helpers

- **Report late default-browser launcher failures.** The 0.7.62 opener settles as unconfirmed after five seconds. Offer a callback or child lifecycle port that can still report a later launch failure, allow an injected launcher for tests, and preserve the existing Unix fallback and silent handling of signal termination.
- **Provide a tool-call queue with a drain operation.** Serialize writes, track concurrent reads independently and wait for both during shutdown, including work queued while draining. Keep a failed write from blocking the next write.
- **Provide safe input field summaries.** Format deduplicated JSON Pointer paths with root handling and caller-set caps. Include explicitly requested custom refinement messages only, while omitting standard schema messages and input values.
- **Define the compatibility policy for legacy WAV chunk identifiers.** The current Studio reader uses Node ASCII decoding, which masks high bits in identifiers. The 0.7.62 validator compares the raw bytes and rejects inputs Studio currently accepts. A compatible migration needs an explicit host-selected legacy parsing policy.
- **Expose React lifetime guards.** Provide an action guard invalidated by unmount and a subscription guard that disposes tracked subscriptions on cleanup and pauses and resumes them with caller-controlled page activity and window visibility.

## Studio extension services

- Publish a reusable desktop host binding for `@jini-ai/plugins/host/node`, including the SDK, its resolver and a contained worker runner for macOS and Windows. Studio needs to install and activate host plugins without importing third-party code into its server.
- Expose a standalone SQLite migration for `SqlExternalMcpServerRepo` and a destination-bound async credential reference port for `createMcpFederationInstaller`. Studio needs the connector to resolve the current credential at use time and keep the value out of connection DTOs, command arguments and logs.

## Local observability

- Reserve the browser delivery queue for errors when page render and paint events fill it, and preserve incident rows against bursts of page records during SQLite size pruning. The SQLite write queue in the published provider already reserves room for incident writes; that reserve does not cover browser delivery or retention.
- Let hosts set the SQLite trace writer's synchronous policy through the published trace opener. The node:sqlite trace driver currently sets NORMAL explicitly. Studio's durable application database already uses FULL.
- Reconcile an open job attempt as interrupted when its owning launch is confirmed to have ended unexpectedly, preserving measured times and leaving the unknown end time empty.
- Let managed downloads verify transformed response bytes through a streaming decompression option.
