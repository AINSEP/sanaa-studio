# Phase 3 · Canvas basics

Canvas edits now save at commit time with a revision and a durable per-document undo/redo history. The same dispatcher serves Studio, MCP and agent actions. No video features changed.

## What shipped

- Sketch now renders with the published `@jini-ai/canvas@0.7.8` Excalidraw binding. The CanvasEngine methods and shared conformance suite remain in place. The old direct adapter package is gone. The small `packages/canvas-sketch` shim projects stable Sanaa layer IDs and turns native pointer events into typed tool intents. Native scene files and native history are not persisted. See [Jini integration requests](../jini-requests.md) for what the published higher-level surface is missing and when the shim can be removed.
- Undo, redo and history are exposed through `canvas.history.list`, `canvas.history.undo` and `canvas.history.redo`. `canvas.history.batch` applies ordered layer edits to one artboard atomically. The native agent instructions direct the agent to use it when a set of edits should undo together. A drag or multi-layer pose is one edit. No-op edits do not consume a revision. The old `canvas.undo` tool remains an alias.
- Canvas document state, its monotonic revision and its history cursor are committed together in one SQLite statement. Stale edits are refused. The UI distinguishes Saving, Saved and Edit not saved. A server crash no longer strands the data directory behind a stale PID file.
- Canvas images retain Library asset IDs. The canvas and Layers panel show missing media. Select the layer and use Relink image, or call `canvas.media.links` and `canvas.media.relink`. Relinking is undoable. PNG export refuses an unavailable visible image rather than silently exporting incomplete art.
- Design supports marquee, drag reorder, lock and hide, align and distribute, and double-click text editing. Copy, paste, duplicate, keyboard delete, arrow nudge, undo/redo, select all, and escape all run through tools. `canvas.shortcuts.list` publishes the bindings. The workspace uses a compact top toolbar, a central artboard, and scrollable Layers and Properties to the right. The assistant has its own column. Colors build on the published Jini tokens and the new command and status controls use UI-kit.

## Decisions and limits

- The history keeps at most 50 commands. Older entries are also evicted when their serialized snapshots exceed a 12-million-character budget. The latest command is always kept. A new edit after undo discards redo. Legacy projects retain their one existing undo slot. Selection, camera and the Studio-local clipboard are session state, not document history.
- Every library import creates managed bytes, so moving an original external file normally does not break a canvas. If the managed copy is absent, relink to an existing image or import the replacement into Library first. Relink changes the layer reference, not the underlying asset record.
- Marquee selects fully enclosed visible, unlocked layers, with Shift adding to the selection. Drag reorder operates among siblings. Align and distribute use stored unrotated bounds and require a common parent. Shift-arrow nudges 10 artboard pixels instead of one. Enter or blur commits a Design text edit and Escape cancels it. Sketch remains an ink editor with existing artwork as backing layers, not a second text editor.
- No stubs were added for video, richer typography, or additional vector operations.

## Verification

- Frozen pnpm install passed with the existing Excalidraw/Radix React 19 peer warnings. No new package override was needed beyond the Jini version pin.
- The focused tests passed on memory and SQLite. The crash fixture held a real SQLite write open, checked that the rollback journal existed, killed the writer with SIGKILL, then reopened and verified that the last acknowledged document revision and redo cursor survived. The media test moved a real managed image out of its blob path, verified the missing state and typed export refusal, relinked it, and undid the relink.
- The full serial `pnpm check` passed once, with 54 tests, 0 failures and 0 skips. Studio parity reported 57 operations and 89 marked controls. The English dictionary gate checked 240 static labels. The suite includes both CanvasEngine adapters and the Paper vector contract.
- `pnpm build` passed. Vite emitted upstream `"use client" ... was ignored` messages and its `Some chunks are larger than 500 kB after minification` warning. Neither prevented the build.
- The compiled server printed `SANAA_READY`, refused a concurrent host on the same data directory, then reopened that directory after SIGKILL with the saved revision and agent batch redo intact. It served the Canvas route and exited normally on SIGTERM. The compiled Studio/chat smoke test also passed. A separate SQLite upgrade smoke verified that a legacy one-slot project could undo and redo after migration.
- Browser verification at 1200×800 and 1440×900 could not run. The existing Chrome launcher reported `browserType.launch: Target page, context or browser has been closed`, `kill EPERM` and `signal=SIGABRT`. The escalation tool returned `Rejected("approval request failed")`. The layout and pointer gestures were not visually verified on a real browser in this phase.

## Try it

```sh
mkdir -p .cache
pnpm install --frozen-lockfile
pnpm check
pnpm build
SANAA_DATA_DIR="$PWD/.cache/canvas-preview" node apps/server/dist/server.mjs
```

Open the printed loopback URL and choose Canvas. Create a Design document, open New layer and add a text layer. Double-click it, edit the text, press Enter and check the Saved revision. Use the toolbar or shortcuts to undo and redo across a restart. Switch to Sketch, make an ink stroke, and check that it appears in the same undo history. For a focused automated run:

```sh
node --conditions=@sanaa/source --import tsx --test --test-concurrency=1 features/canvas/tests/*.test.ts apps/server/tests/canvas-media.test.ts
```
