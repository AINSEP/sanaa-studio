# FigCraft module

**Pinned release: 0.21.0** (2026-12-22, from 0.20.0). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 93 commands added, none removed. Notes below that name 0.20.0 were made with that release. The macOS program has not been run at 0.21.0.

FigCraft 0.20.0 is the pinned UI design engine. Sanaa runs the upstream CLI as a separate program through the Craft harness.

## Release verification

- Both release downloads matched their expected sizes and SHA-256 digests in `SHA256SUMS.txt`. The macOS universal CLI zip expands to 241,412,168 bytes in one top folder, `figcraft-cli-0.20.0-macos-universal`. The Sanaa artifact offers macOS on Apple silicon and Intel. The Linux build was used for catalog generation.
- On Linux x86-64, `--version` printed `figcraft-cli 0.20.0` followed by a newline. The macOS executable was inspected in its archive.
- The Linux CLI served MCP over stdio using `mcp --headless --automation-read-root <in> --automation-write-root <out>`. Its `mcp --help` lists both automation roots. Headless mode runs without a window.
- Headless MCP `list_commands` with `brief: false` returned 716 commands. The response is text. Each full row was matched against `figcraft-cli commands --json` from the same verified binary before copying its ID, label and parameter text into `catalog/0.21.0.json` in ID order.
- Both archives carry `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE`. FigCraft is offered under MIT or Apache-2.0. The release also carries `OFL-*.txt` notices for its bundled SIL Open Font License 1.1 fonts.

## Tool inputs

| Tool | Risk | Input |
| --- | --- | --- |
| `fig.inspect` | read | A Library asset ID and optional layer, scope and tree controls from `inspect.designContext`. |
| `fig.export` | write | A Library asset ID, a fresh result ID, a format and optional rendering controls from `file.export`. |
| `fig.convert` | write | A Library asset ID, a fresh result ID and an output format. The catalog documents opening a file, saving `.figcraft` and exporting interchange and rendered formats. The CLI has a dedicated `convert` subcommand with additional `.json` output. It accepts `--strict` for `.figcraft`, `.fig` and `.penpot`. |
| `fig.run_command` | write | A Library asset ID, a fresh result ID and up to eight `{command, params}` steps. The schema checks paths, hidden characters, size and nesting before engine launch. `text` and `characters` are literal layer content in `node.create` or `node.set`. FigCraft checks the meaning of each command and parameter. |

## Studio integration

- The module reads native FigCraft projects, Figma and Penpot archives, FigCraft JSON and supported Library images. Native outputs use the Library's Craft project type. PNG, JPEG, WebP, SVG and PDF use their existing Library types. Figma, Penpot, JSON and Android Vector Drawable files use the matching Library project or document type.
- `fig.inspect` sends `inspect.designContext` and returns bounded engine text from a decoded JSON reply. `fig.export` uses `file.export`. `fig.convert` uses the CLI's `convert` subcommand with explicit input/output roots and forwards `--strict` when requested. `fig.run_command` opens the staged design, runs the steps in order, and saves a native copy with `file.saveAs`.
- The Modules tab offers the pinned macOS universal build (107 MB rounded), with confirmation, progress, cancellation, removal and the release's license and font notices. Sanaa offers no Linux or Windows installs for this engine.
- Sanaa finds `figcraft-cli` under `<data>/engines/figcraft/<pinned version>/` or at the absolute `SANAA_FIGCRAFT_PATH` override. A bad override fails closed. The shared harness checks the pinned executable version and headless identity.
- The FigCraft workspace page lets the owner pick a Library design, inspect it, export a PDF and cancel a pending export. The tools also expose catalog search and parameter documentation. Completed writes produce fresh Library assets with provenance, and `fig.job.get` exposes progress and results. Typed errors keep their code and message, and 5xx errors carry an incident ID.

- Write tools accept a per-job `stripMetadata` override. The shared harness validates staged file types, checks output containment and limits inspections to two at a time.

## Sandbox scope

- Version checks read the engine's install directory and have no writable folders. With a custom path, the sandbox grants read access only to the executable.
- Document jobs additionally read their staging directory. Sanaa copies just the Library source to `in/` and leaves that folder read-only. Edits write to `out/` and the private `home/` (including `home/tmp/`). Inspection writes are limited to its temporary `home/`. The Library and the source file's original directory are outside the job scope.
- Seatbelt denies network access and starting other programs. The shared profile allows selected system libraries and dyld caches, OS Cryptexes, shared fonts and color profiles, ICU, locale and time zone data. It grants parent path metadata and access to standard runtime devices. The exact allowlist is in `apps/server/src/adapters/craft/sandbox.ts`. Only null, zero and dtrace helper devices also allow writes. Every launch uses the shared memory watch, disk budget and timeout. A missing sandbox makes the engine unavailable.

## Format limits

- Android Vector Drawable XML is an export format. FigCraft 0.20.0 has no importer for it.
- Studio shows JSON projects created by FigCraft conversion. For compatible imported JSON, call the FigCraft tools with the Library asset ID. Generic JSON uploads carry no FigCraft provenance.

## Open questions

- Qualify the real macOS release under Seatbelt, including rendering and font behavior, conversion fidelity and memory and disk limits on larger files. This wiring was exercised with a fake CLI on Linux.
- The Library recognizes the pinned writers' package signatures. Confirm compatibility with third-party .fig and Penpot archives that use a different header or entry order.
- Linked files and fonts outside the job are unavailable. Confirm how the engine reports missing resources and commands that require a GUI or network.

## Editor page

`/modules/figcraft/editor` frames FigCraft 0.21.0's own web build, unmodified, in its embedding mode with its page API (`?host=parent&control`). The documents page keeps its path as **Design tools**. Proven on a Linux build machine without a graphics card, with software WebGL.

- **Opens** a Library `.figcraft`, Figma, Penpot, design JSON, SVG, PNG, JPEG or WebP file in a new tab, by the editor's open message. It starts on its home screen without a document, and the tools say so. A file it cannot read is refused with FigCraft's own reason. Proven with `.figcraft`, SVG and PNG.
- **AI edits** run as FigCraft commands (`window.figcraft`). `fig.document.revert` uses `edit.undo` across the whole file, checked against the document written as `.figcraft` (the same bytes for the same document). It leaves the document alone after a hand edit or when another tab is in front.
- **Save to Library** always writes a `.figcraft` document, named after the file that was opened, with that file as its source. An SVG or picture therefore becomes a new `.figcraft` item. It uses `file.saveAs` with `data`, so the tab keeps its unsaved dot.
- **The editor's own Save** (Ctrl+S) files the document in the Library. Its exports arrive there too.
- Its right-hand column is about 240 px wide, so Studio's chat sits beside the editor (340 px).

### Limits

- Figma, Penpot and JSON files were not tried in the editor page.
- Each AI step and each pause after the owner's input writes the whole document once, to compare it. Large documents have not been timed.
