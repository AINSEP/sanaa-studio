# Sanaa Studio roadmap

Studio and its data run on the user's machine, but media is not promised to stay there: AI generation (image, video, voiceover, background removal) uses hosted providers such as Higgsfield or Kling through Jini's media providers. Outside services are reached through agentic plugins, integrations and MCP. Gaps not yet scheduled: `missing.md`.

**Engine rules:**
- **TypeScript first.** Python only when it's clearly the right tool, and then as an optional external install, never bundled.
- **No ONNX runtime.**
- **FFmpeg is bundled** in the full desktop app (LGPL build). A possible Lite edition may leave it out. Everything else heavy (AI models) is detected or installed on demand, never bundled.
- **No big external apps.** Sanaa never installs or integrates ComfyUI or Blender.
- **An interface (port) for everything:**
  - each engine (Excalidraw, Konva or Fabric for the canvas; native model runners for image AI; FFmpeg for video) is an adapter behind a port that the feature owns;
  - every adapter passes the same conformance suite, so engines can be swapped or used as fallbacks;
  - layout follows the workspace shape: `features/*` own ports, `packages/*` hold engine adapters, `plugins/*` hold external-tool vendor plugins.

## Next
1. **In-app AI chat.** The user's own Claude, Codex or Gemini sign-in drives the dock.

## Shipped in Phase 3
- **Canvas basics.** Published Jini Sketch binding, durable canvas undo/redo and autosave, missing-media relink, and Design editing controls. [Phase 3 report](reports/phase-3-canvas-basics.md).

## Shipped in Phase 2c
- **Brand kit and fonts.** Multiple kits with an active brand read tool, one-step canvas styling, local TTF/OTF import, and Google Fonts downloads with their notices. [Phase 2c report](reports/phase-2c-brand-fonts.md).

## Planned
5. **AI image tools,** local first:
   - background removal (rembg/BiRefNet, MIT);
   - object select and erase (SAM 2.1, Apache-2.0, plus inpainting);
   - upscaling.

   These are optional workers detected at runtime. Results are new library assets with provenance.
6. **Templates and magic resize.**
   - Templates: saved designs with editable slots.
   - Resize: one design becomes target sizes (Instagram, TikTok, YouTube and more). Pinned-edge and scale rules come first; then the AI proposes layouts using the canvas locator tools, and the user accepts or undoes each one.
7. **Vector tools.**
   - Phase 2b ships path layers, simple SVG import and Paper.js boolean operations.
   - Artboards export as SVG. Next, richer import, then a pen tool with Bézier handles.
   - Then components and auto layout.

## Later or undecided
- **Stock media** (owner undecided). Free, commercial-use sources with APIs: Pexels, Unsplash and Pixabay (each needs a free API key, and each has its own license terms) and Openverse (Creative Commons). Search through one tool; save license and attribution with each asset.
- Video timeline; motion graphics (Revideo, dotLottie); audio sync (the interview workflow).
- **Modules tab** (owner decided 2026-12-09). Sanaa ships small with no engines. A prominent top-level nav tab has a drop-down listing every free optional module (photo, video, vector, PDF, audio, motion, lighting and more) with its size. Not in Settings. The assistant offers to add a missing module when a task needs it. **State (M5):** module glue is compiled into Sanaa, with no runtime code loading. A module may declare an engine artifact: pinned URL, size and SHA-256 per platform. The owner installs that engine from the tab, with progress and Cancel. Remove deletes the engine. Only the owner can use these tools, the server enforces it, and downloads are HTTPS only with checked archives. See `features/photocraft/STATUS.md`. Still open: the drop-down, engine updates, and more modules.
- **Crash reports** (owner asked 2026-12-08; proposal not yet approved). Turn on Electron's built-in crash reporter and offer an opt-in Sentry plugin where the user pastes their own key. Both are off by default. Reuse `@jini-ai/diagnostics` for scrubbing and capture. OpenTelemetry is opt-in and only sends when the user sets a destination.
- **PDF tools** (owner asked 2026-12-08; decision open). A shared, optional Jini package wrapping pdf.js (Apache-2.0) and pdf-lib (MIT), or the PdfCraft engine program started on demand. No Rust rewrite into Jini. PdfCraft's required OCR needs the same model check as other engines.
- Collaboration, mobile and publishing: out of scope for now. Publishing goes to other apps over MCP.
