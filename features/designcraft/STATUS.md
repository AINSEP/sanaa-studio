# DesignCraft module

**Pinned release: 0.23.0** (2026-12-22, from 0.22.0). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 42 commands added, none removed. Notes below that name 0.22.0 were made with that release. The macOS program has not been run at 0.23.0.

## Verified release

- Sanaa pins the upstream macOS universal CLI archive for DesignCraft 0.22.0. Its SHA-256 matches the release's `SHA256SUMS.txt`. The zip holds 246,810,585 bytes of uncompressed files in `designcraft-cli-0.22.0-macos-universal/`. Sanaa's install metadata covers both macOS architectures.
- The Linux x86_64 release tarball was verified against its published SHA-256 before extraction. Its `bin/designcraft-cli --version` prints exactly `designcraft-cli 0.22.0`. Sanaa uses this build for catalog generation and qualification. Linux and Windows installs are outside this module's download offer.
- `designcraft-cli mcp --automation-read-root <in> --automation-write-root <out>` starts the headless in-process server over stdio. The CLI help describes these flags. Headless is the default without `--connect`. DesignCraft does not require PhotoCraft's `--headless` or `--no-gpu` flags.
- MCP initialization reported server `designcraft`, version `0.22.0`. MCP `list_commands` with `enabledOnly: false` returned 570 rows, including commands disabled in the starting document. The catalog keeps each row's ID, label and parameter documentation.
- Both archives contain `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE`. DesignCraft is dual-licensed under MIT or Apache-2.0 at the recipient's option. `NOTICE` credits third-party assets and their licenses. Both archives include 13 `OFL-*.txt` notices for bundled fonts.

## Tool contracts

- `design.inspect` reads a Library asset via the catalog's `file.open` and `document.inspect`.
- `design.export` writes a PDF via `file.exportPdf`. Its page selections use 1-based positions. The host supplies the output path.
- `design.convert` uses `file.open` and `file.saveAs` to convert to native DesignCraft or IDML. IDML exports report omitted editorial notes and flattened endnotes in the job notices.
- `design.run_command` takes one or more catalog steps and targets a new native DesignCraft project. The contracts bound step count, size, depth and path-like strings. DesignCraft validates each command's own parameters. The only path exemption is `text`, which `frame.create` and `text.insert` use for literal story content. Hidden characters are refused there too.
- `design.create` takes no source: an optional name, `file.new` settings (preset, intent, size, pages, facing pages, columns, gutter, margins, bleed; sizes in points) and any number of steps, saved with `file.saveAs` as a new native project. That `file.new` works on an engine with nothing open is checked by `craft-modules.e2e.test.ts` in CI; the other tests use a fake CLI.
- The Linux CLI was exercised headlessly with a generated two-page project. It opened and inspected the native file, exported the first page to PDF, and converted native to IDML and back.

## Studio integration

- The module reads native DesignCraft and IDML projects. Native outputs use the Library's Craft project type, IDML uses the Library project kind, and PDF uses the existing Library document type.
- `design.inspect` sends `document.inspect` and returns bounded engine text from a decoded JSON reply. `design.export` uses `file.exportPdf`, including the requested 1-based pages and PDF options. `design.convert` uses `file.saveAs` and reports IDML format losses. `design.run_command` opens the staged layout, runs the steps in order, and saves a native copy with `file.saveAs`.
- The Modules tab offers the pinned macOS universal build (125 MB rounded), with confirmation, progress, cancellation, removal and the release's license and font notices. Sanaa offers no Linux or Windows installs for this engine.
- Sanaa finds `designcraft-cli` under `<data>/engines/designcraft/<pinned version>/` or at the absolute `SANAA_DESIGNCRAFT_PATH` override. A bad override fails closed. The shared harness checks the pinned executable version and headless identity.
- The DesignCraft workspace page lets the owner pick a Library design, inspect it, export a PDF and cancel a pending export. The tools also expose catalog search and parameter documentation. Completed writes produce fresh Library assets with provenance, and `design.job.get` exposes progress and results. Typed errors keep their code and message, and 5xx errors carry an incident ID.

- Write tools accept a per-job `stripMetadata` override. The shared harness validates staged file types, checks output containment and limits inspections to two at a time.

## Sandbox scope

- Version checks read the engine's install directory and have no writable folders. With a custom path, the sandbox grants read access only to the executable.
- Document jobs additionally read their staging directory. Sanaa copies just the Library source to `in/` and leaves that folder read-only. Edits write to `out/` and the private `home/` (including `home/tmp/`). Inspection writes are limited to its temporary `home/`. The Library and the source file's original directory are outside the job scope.
- Seatbelt denies network access and starting other programs. The shared profile allows selected system libraries and dyld caches, OS Cryptexes, shared fonts and color profiles, ICU, locale and time zone data. It grants parent path metadata and access to standard runtime devices. The exact allowlist is in `apps/server/src/adapters/craft/sandbox.ts`. Only null, zero and dtrace helper devices also allow writes. Every launch uses the shared memory watch, disk budget and timeout. A missing sandbox makes the engine unavailable.

## Open questions

- Qualify the real macOS release under Seatbelt, including PDF standards, font behavior and IDML round trips. This wiring was exercised with a fake CLI on Linux.
- Sanaa stages one Library file per job. Linked images, adjacent Document Fonts and other external resources are outside the sandbox. Confirm how the engine reports those missing resources.
- InDesign .indd and .indt imports still need Library ingestion and qualification.

## Editor page

`/modules/designcraft/editor` is DesignCraft's own 0.23.0 web build, unmodified. The chat lies over its right-hand column (260 px at every window size, below the menu row). The page layout tools page keeps its path.

- **Appearance.** Studio sets the saved appearance mode before the iframe opens, using the editor-specific mode field when one is already saved. The row tracks the editor’s saved mode. Once open, the editor stays mounted and keeps its appearance and document when Studio changes mode. A new frame applies Studio’s mode if it has changed.

- **Reload to match theme.** When the open editor no longer matches Studio, a button (or, with the setting on, the theme change itself) saves the front document to the Library, reloads and reopens it; undo history starts over. It stays as it is while any other document is open, saved or not: DesignCraft has no close-all and no unsaved warning on the web. Studio checks by comparing the drawn tab strip across Next Document, and proves the shortcut works by opening the filed copy as a second tab. It was run with WebGL2 in software; on a graphics device where the canvas cannot be read it says it could not check and does not reload.

- **Driving it.** The build has no embedding mode and no page object. Studio presses Ctrl+O and answers the file picker, presses Ctrl+S and takes the file the download would have been, and presses Ctrl+W.
- **AI tools.** `design.document.open|look|edit|revert|save` take a `.designcraft` or IDML Library file. `edit` runs catalog commands with the DesignCraft engine on a copy of the open document and swaps it in front: save, close (no question, as it was just saved), open. The editor's own undo history starts over; `revert` takes the last AI edit back. `look` returns page 1 as a PNG made by `file.exportPng` and what `document.inspect` says.
- **Saving.** `design.document.save` adds a `.designcraft` Library item with the opened file as its source, also when an IDML file was opened.

Known limits:
- DesignCraft 0.23.0 registers no `beforeunload` guard, also when it runs alone: reloading the page drops unsaved work without asking (ArtCraft's fault; to see it, draw a rectangle and reload). Studio therefore warns after any click or key in the editor that follows an open or save of its own, even when nothing changed. Work started before Studio opened or saved anything is not guarded.
- The editor's own Save and exports download in the browser, as they do when it runs alone. They do not reach the Library; use Save to Library.
- With a modal dialog open in the editor, the tools answer that DesignCraft did not answer. The page does not say whether a document is open, so a save that gets nothing names both causes: nothing open, or a dialog.
