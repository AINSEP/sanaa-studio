# Sanaa Studio

Sanaa means “art” in Swahili. Sanaa Studio is a local creative workspace with a media library, an image canvas, and FFmpeg-backed video editing. Studio controls and agents use the same validated tool dispatcher.

## Run locally

Use Node 24 and pnpm 10.33.2. Build once, then open either shell.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm studio
# Or, in a separate run:
pnpm desktop
```

Browser mode prints a loopback URL when ready. It uses `.sanaa/` in the current directory unless `SANAA_DATA_DIR` is set. Electron uses its application data directory by default. Do not point two running hosts at the same directory. Set `SANAA_PORT` for a fixed browser-mode port.

Start in **Library** to import PNG, JPEG, WebP, MP4, MOV or WebM up to 64 MiB each. Folders can be nested. Trash is recoverable. **Video** probes clips, extracts poster frames, trims, concatenates and transcodes to MP4. Select a job to see progress or cancel it. The original media stays intact.

FFmpeg and ffprobe must be installed on absolute PATH entries. Use an FFmpeg build that supports H.264 encoding via `libx264` and AAC. Studio does not bundle either binary. If the tools are missing, Video displays setup instructions. The app-managed installer is wired for checksum-verified artifacts, but automatic downloads are unavailable until a platform build is pinned.

## Canvas

**Design** supports dragging and resizing layers, marquee selection, and double-click text editing. Use the Layers panel to drag layers into order, lock or hide them, and the Properties panel to align or evenly distribute a selection. **Sketch** uses the published Jini Excalidraw adapter for ink, with the same document and undo history as Design. Export an artboard to Library as PNG from either mode.

Each finished edit autosaves. The **Saved** badge shows the acknowledged revision. Use Undo and Redo across restarts, or open **Keyboard shortcuts** for copy, paste, duplicate, delete, selection and nudging. Copy and paste use Studio’s own clipboard. An image layer stores a Library asset ID. If its managed file is missing, select the layer and choose **Relink image** in Properties. Import the moved file into Library first if it is not listed.

Agents can read `canvas.history.list`, `canvas.media.links` and `canvas.shortcuts.list`. Use `canvas.history.batch` for a set of layer edits that should save and undo together.

## Connect an agent

Use a local MCP client that supports Streamable HTTP. While Studio is running, its data directory contains a private `mcp.json` file with the current URL and authorization header. Treat this file as a local credential. It changes on restart and is removed on normal shutdown. Do not commit it or publish the loopback port.

The MCP server exposes `search_tools`, `describe_tool`, `execute_delegated_tool` and `execute_readonly_delegated_tool`. Search for “trim footage” and run `video.trim` with a Library asset ID. Describe the command if its input signature is unclear. Poll the returned job ID with `video.job.get`. Review requests awaiting owner approval in Studio. The local console accepts `/describe TOOL` and `/invoke` followed by JSON with `id` and `input`. Studio does not bundle a language model.

Electron's automation endpoint is loopback-only at `127.0.0.1:9222` by default. Set `SANAA_AUTOMATION_PORT` to use another port, or run `pnpm desktop -- --disable-sanaa-automation` to turn it off. This endpoint is separate from MCP. A local process can drive the Electron window while automation is enabled.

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

CI runs `pnpm check` and builds sequentially. For a targeted contract run, use `node --conditions=@sanaa/source --import tsx --test features/canvas/tests/canvas.test.ts`. Canvas changes and recovery tests are covered in the [Phase 3 report](development/reports/phase-3-canvas-basics.md). See the [Phase 1 report](development/reports/phase-1-scaffold.md) for scaffold and desktop details.
