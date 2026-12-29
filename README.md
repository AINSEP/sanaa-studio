# Sanaa Studio

Sanaa means “art” in Swahili. Sanaa Studio is a local creative workspace with a media library, an image canvas, and FFmpeg-backed video editing. Studio controls and agents use the same validated tool dispatcher.

## Run locally

Use Node 24 and pnpm 10.33.2. The desktop app needs macOS 13 or later on a Mac. Build once, then open either shell.

```sh
pnpm install --frozen-lockfile
pnpm build
SANAA_PORT=4310 pnpm studio
# Or, in a separate run:
pnpm desktop
```

Browser mode prints a one-time owner pairing link and opens it in your default browser. The link expires after two minutes. Set `SANAA_OPEN_BROWSER=0` to open it yourself. If you lose the session or the link expires, restart the server for a fresh link. Electron pairs its window automatically. Browser mode uses `.sanaa/` in the current directory unless `SANAA_DATA_DIR` is set. Electron uses its application data directory by default. Do not point two running hosts at the same directory.

Start in **Library** to import PNG, JPEG, WebP, MP4, MOV or WebM. Videos may be up to 2 GiB and pictures up to 256 MiB, as far as free disk space allows. Folders can be nested. Trash is recoverable. **Video** probes clips, extracts poster frames, trims, concatenates and transcodes to MP4. Select a job to see progress or cancel it. The original media stays intact.

The desktop apps include Studio’s own LGPL build of FFmpeg and ffprobe. In browser mode, **Install FFmpeg** on the Modules page downloads a checksum-pinned build. Studio can also find both programs on absolute PATH entries. Studio’s copy takes priority and uses the computer’s copy for work it cannot do, such as burning captions into video.

On Linux x64, capable Studio builds use a separate download of Cisco OpenH264 for MP4 and preview proxies. **Install FFmpeg** downloads and verifies the binary on your device when the codec is enabled, which is the default. When the codec is disabled, missing, or unavailable in the installed build, Studio falls back to a compatible FFmpeg on PATH for MP4. On Windows, Studio uses Media Foundation for MP4, with the same PATH fallback when needed. See the [FFmpeg documentation and licence notices](packages/ffmpeg/README.md).

### Desktop releases

Set the version in `apps/desktop/package.json` and tag that commit `desktop-v<version>` (for example, `desktop-v0.2.0`). The tag workflow publishes only after both Studio workflows and all four installer builds and smoke checks pass. It leaves GitHub’s latest-release marker alone. Studio looks for the highest stable desktop version with metadata for its platform and ignores FFmpeg releases.

For macOS updates, configure these GitHub Actions secrets:

- `MAC_CSC_LINK` holds the base64-encoded password-protected Developer ID Application certificate and private key exported as a `.p12`.
- `MAC_CSC_KEY_PASSWORD` holds the export password.
- `MAC_APPLE_ID` holds the Apple account with notarization access.
- `MAC_APPLE_APP_SPECIFIC_PASSWORD` holds an app-specific password for that Apple account.
- `MAC_APPLE_TEAM_ID` holds the Apple Developer team ID.

With any of these missing, the workflow builds macOS DMGs and leaves the macOS update ZIPs and metadata out of the release. Those builds require manual replacement with a signed and notarized installation before they can receive in-app updates. Keep the same Apple signing team across releases. Windows uses the NSIS installer and Linux uses the AppImage for in-app updates.

## Canvas

**Design** supports dragging and resizing layers, marquee selection, and double-click text editing. Use the Layers panel to drag layers into order, lock or hide them, and the Properties panel to align or evenly distribute a selection. **Sketch** uses the published Jini Excalidraw adapter for ink, with the same document and undo history as Design. Export an artboard to Library as PNG from either mode.

Each finished edit autosaves. The **Saved** badge shows the acknowledged revision. Use Undo and Redo across restarts, or open **Keyboard shortcuts** for copy, paste, duplicate, delete, selection and nudging. Copy and paste use Studio’s own clipboard. An image layer stores a Library asset ID. If its managed file is missing, select the layer and choose **Relink image** in Properties. Import the moved file into Library first if it is not listed.

Agents can read `canvas.history.list`, `canvas.media.links` and `canvas.shortcuts.list`. Use `canvas.history.batch` for a set of layer edits that should save and undo together.

## Connect an agent

Use a local MCP client that supports Streamable HTTP. While Studio is running, its data directory contains a private `mcp.json` file with the current URL and a limited agent credential. It cannot authorize Studio's owner routes or approve actions. Writes from this credential appear in Studio for owner review. The credential rotates on restart and is removed on normal shutdown. Do not commit it or publish the loopback port.

The MCP server exposes `search_tools`, `describe_tool`, `execute_delegated_tool` and `execute_readonly_delegated_tool`. Search for “trim footage” and run `video.trim` with a Library asset ID. Describe the command if its input signature is unclear. Poll the returned job ID with `video.job.get`. Review approval cards for spending, posting, sending and deleting in Studio. Local edits and exports run directly. The local console accepts `/describe TOOL` and `/invoke` followed by JSON with `id` and `input`. Studio does not bundle a language model.

Electron automation is off by default. For development with throwaway data, use `pnpm desktop -- --enable-sanaa-automation` for loopback port 9222 or set `SANAA_AUTOMATION_PORT` for another port. A local process can drive the owner window while automation is enabled.

Studio does not send telemetry or media to an external service. Connecting an external MCP client delegates access according to that client's own data handling.

## Review and verify

```sh
pnpm lint
pnpm boundaries
pnpm typecheck
pnpm parity
pnpm i18n-check
pnpm metrics
```

Locally, run only `pnpm check:quick` (Oxlint, then the tsrs type check). Tests and coverage never run on a developer machine. CI runs the full `pnpm check` (lint, boundaries, type check, tests, parity, dictionary, metrics), the tsrs declaration emit, and the builds. Canvas changes and recovery tests are covered in the [Phase 3 report](development/reports/phase-3-canvas-basics.md). See the [Phase 1 report](development/reports/phase-1-scaffold.md) for scaffold and desktop details.
