# VectorCraft module

**Pinned release: 0.27.0** (2026-12-22, from 0.25.3). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 54 commands added, none removed. Notes below that name 0.25.3 were made with that release. The macOS program has not been run at 0.27.0.

VectorCraft edits and converts Library artwork with the pinned, separately installed VectorCraft CLI. Its Studio workspace converts Library assets to SVG, PNG or PDF. Its tools also inspect artwork, export with format-specific settings and apply catalog steps.

## Release qualification (part 1)

- The Linux x86-64 release printed exactly `vectorcraft-cli 0.25.3` with `--version`. The tarball was 248,772,600 bytes. Its SHA-256 matched the task pin and the upstream `SHA256SUMS.txt` before extraction.
- The CLI supports headless MCP on stdio. The catalog came from `vectorcraft-cli --safe-mode mcp --headless --automation-read-root <in> --automation-write-root <out>` in private temporary directories. The server identified itself as `vectorcraft` version `0.25.3`, with `Backend: headless.` in its instructions. VectorCraft's help lists its folder flags and headless mode. PhotoCraft's `--no-gpu` flag is absent from that help.
- The MCP `command_list` call with `brief: false` returned 1,686 distinct IDs. The catalog records every returned ID, label and parameter description, including 540 desktop-only commands that need an open VectorCraft window.
- A temporary headless session opened and inspected an SVG, drew a rectangle and literal text, and exported PNG and PDF. The session also opened a PNG and exported it as SVG. That conversion preserves the raster as an image in the SVG. Image tracing is a separate operation.
- Sanaa's current Library probe reported 3000 × 4000 for a 4000 × 3000 JPEG tagged with EXIF orientation 6. The Linux CLI reported a portrait artboard in points for the same file.
- The universal macOS CLI zip was 177,859,228 bytes and matched the pinned SHA-256. Its single top folder is `vectorcraft-cli-0.25.3-macos-universal` and its files total 364,240,141 unpacked bytes. Sanaa's existing archive verifier unpacked it within the installer limits. The installer metadata offers this zip for Apple Silicon and Intel Macs. Linux and Windows have no Sanaa installer entry for this release.
- VectorCraft is dual-licensed under MIT or Apache-2.0. Both checked archives carry `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE` and `ASSETS.md`. They also carry bundled font OFL texts and third-party license and notice files under `licenses/`, including the MPL-2.0 license and notices for the unmodified acadrust dependency.

[VectorCraft v0.25.3 release](https://github.com/storytold/vectorcraft/releases/tag/v0.25.3)

## Input contracts

| Tool | Risk | Input |
| --- | --- | --- |
| `vector.inspect` | Read | Library asset ID and optional scope from `document.inspect`. |
| `vector.convert` | Write | Library source and new asset IDs, output format and optional zero-based artboard. Uses `document.open` followed by `document.export`. |
| `vector.export` | Write | The Library IDs and one of SVG, PNG or PDF, with format-specific options from `document.export`. |
| `vector.run_command` | Write | The Library IDs, one to eight ordered command steps and an optional output format. The engine resolves step IDs and command parameters. |

Sanaa supplies staged source and output paths. The step contract checks Unicode, JSON depth and size, and path-like strings throughout parameters. `text` is the sole path exception because `text.create` uses it for the words drawn on the artboard. Hidden characters are still refused in that field.

## Installation and execution

- Modules offers the pinned macOS zip with size, confirmation, progress, cancellation, Remove and license notices. Linux and Windows have no installer entry or supported sandbox for this module.
- Sanaa looks for `<data folder>/engines/vectorcraft/0.27.0/vectorcraft-cli`. An absolute `SANAA_VECTORCRAFT_PATH` selects a custom installation. A bad override refuses the module or edit without falling back. Sanaa never searches `PATH`. The pinned version and sandbox must pass the readiness check before Studio registers the module’s tools or workspace.
- The shared harness checks `--version` in confinement and verifies the version again when headless MCP initializes. Jobs use VectorCraft's safe mode and open a staged SVG, PDF, PNG, JPEG or WebP copy. The shared harness checks staged bytes against the Library MIME and enforces the 8192-pixel and 32-megapixel raster limits.
- `vector.list_commands` searches the pinned catalog, including entries requiring a desktop window. The engine decides what can run headless. A successful edit saves a new Library vector, image or document with its source ID, operation, normalized options and steps, and engine ID and version. Command results default to SVG. Export warnings become a job notice for the owner.
- `vector.describe_command` explains one catalog entry. `vector.job.cancel` cancels queued or running work. `vector.job.get` exposes output IDs, progress, notices and any incident reference. Engine text is bounded, redacted and treated as untrusted data.

## Sandbox scope

Every launch uses the shared `staging-only` macOS Seatbelt policy. A job may read its private staging directory and its managed install directory. The staged input is read-only. Edits write only in `out/` and `home/`, including temporary files in `home/tmp/`. Inspections write only in `home/`. A version check has no writable directory. With a custom executable, read access covers the resolved executable file.

The shared profile allows macOS runtime files, system fonts and color profiles, parent-directory metadata and specific device access. It denies network access and other program launches. The harness applies memory, disk and time budgets and refuses work when the sandbox is unavailable.

## Open questions

- The adapter and profile scope were exercised with a fake executable on Linux. Actual execution of the pinned macOS binary in Seatbelt remains to be qualified.
- Desktop-only catalog entries stay discoverable. The headless engine reports which entries require a window.
- SVG export of a raster embeds that image. Image tracing uses a separate VectorCraft command.

## Editor page

`/modules/vectorcraft/editor` frames VectorCraft 0.27.0's own web build, unmodified, in its embedding mode (`?host=parent`). The tools page keeps its path as **Vector tools**. Proven on a Linux build machine without a graphics card, with software WebGL.

- **Opens** a Library SVG, PDF, PNG, JPEG, WebP or `.vectorcraft` file in a new tab, by the editor's open message. It starts on its Welcome screen without a document, and the tools say so.
- **AI edits** run as VectorCraft commands on the open document (`window.vectorcraft`). `vector.document.revert` uses VectorCraft's Undo, checked against the document written as `.vectorcraft` (the same bytes for the same document; selecting and zooming do not change them). It leaves the document alone after a hand edit or when the edit moved to another tab.
- **Save to Library** writes an SVG or PDF as that format again and everything else, pictures included, as a `.vectorcraft` project. It uses `document.export`, so VectorCraft's tab keeps its unsaved mark.
- **The editor's own Save** (Ctrl+S) shows VectorCraft's Save As dialog the first time; its OK files the document in the format chosen there. Its exports arrive in the Library too.
- Studio's chat covers the right-hand column of panels (347 px), between the menu bar and the two status rows.

### Limits and faults of the build

- After a document has been saved in VectorCraft, its `document.save` command fails in the browser with `no file system here`, also in the build on its own: open an SVG, press Ctrl+S, press Enter, then run `document.save`. Ctrl+S itself keeps working. Studio writes through `document.export` instead.
- Save options chosen in the Save As dialog (compression, version) do not carry over to Studio's own save.
- Each AI step and each pause after the owner's input writes the whole document once, to compare it. Large documents have not been timed.
