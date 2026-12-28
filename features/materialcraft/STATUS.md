# MaterialCraft module

MaterialCraft creates editable procedural materials from templates and bakes their output maps. Its Studio workspace generates packages and bakes PNG maps from Library assets. Its tools also inspect graphs, apply catalog steps and bake with format-specific options.

## Engine release (part 1)

- Version 0.5.0. The verified Linux x86_64 CLI prints exactly `materialcraft-cli 0.5.0 (c913d46 2026-12-07)` followed by a newline for `--version`.
- Headless MCP runs on stdio with `mcp --headless --automation-read-root <in> --automation-write-root <out>`. The CLI accepts `--read-root` and `--write-root` as aliases. It refuses `--no-gpu`.
- The verified Linux CLI identified itself as `materialcraft` version `0.5.0` at MCP initialization. `command_list` returned the 137 rows in `catalog/0.5.0.json`, sorted by ID with the engine's labels and parameter descriptions. The catalog includes commands whose file operations must use dedicated MCP tools.
- The macOS universal CLI zip is 58,554,220 bytes and holds 89,768,975 bytes under `materialcraft-cli-0.5.0-macos-universal/`. Both archive hashes match the release's `SHA256SUMS.txt`. Sanaa's artifact offers macOS arm64 and x64. The Linux archive was used for qualification.
- MaterialCraft is dual-licensed under MIT or Apache-2.0. Both archives ship `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`, `OFL-biz-ud-pgothic.txt` and `OFL-noto-sans-cjk-sc.txt`. `NOTICE` includes the Liberation Mono license and credits other bundled material.

## Tool contracts

| Tool | Risk | Engine command or MCP tool |
| --- | --- | --- |
| `material.inspect` | read | `session.inspect` reports graph and package details. |
| `material.generate` | write | `file.new` creates a material graph from the `empty`, `pbr` or `atomics` template, with an optional name and power-of-two dimensions. |
| `material.export` | write | `file.export` documents the bake options. Headless mode refuses this command in `command_run` and accepts `outputs_export` with a Sanaa-supplied staging directory. |
| `material.run_command` | write | `command_run` executes one or more catalog steps, in order. The engine validates command-specific parameters. |

The Linux qualification created an `atomics` graph with size 32 × 16, inspected it, and baked a PNG through `outputs_export`. `graph.templates` confirmed the three template IDs. Catalog steps have byte, count, nesting, character and numeric limits before engine launch. The only non-path key is `text`, which the graph comment commands store literally. Hidden characters are refused there too.

## Installation and execution

- Modules offers the pinned macOS zip with size, confirmation, progress, cancellation, Remove and license notices. Linux and Windows have no installer entry or supported sandbox for this module.
- Sanaa looks for `<data folder>/engines/materialcraft/0.5.0/materialcraft-cli`. An absolute `SANAA_MATERIALCRAFT_PATH` selects a custom installation. A bad override refuses the module or edit without falling back. Sanaa never searches `PATH`. The pinned version and sandbox must pass the readiness check before Studio registers the module’s tools or workspace.
- The shared harness checks the pinned CLI version in confinement, accepting the release's build suffix. The MCP server must report the pinned version. The engine opens a private copy of the Library package and writes a new, self-contained `.mcraft` Library project for a generation or command job. It accepts `.mcraft` and `.sbs` sources. The harness validates the staged bytes and identifies the native project before launch.
- `material.list_commands` searches the pinned catalog. `material.export` bakes the requested connected outputs and files PNG, JPEG or WebP maps as Library images. Each result records its source ID, normalized request and steps, operation, and engine ID and version. Generation from a template has an empty source list. Bakes default to PNG and publish maps in filename order with stable output IDs.
- `material.describe_command` explains one catalog entry. `material.job.cancel` cancels queued or running work. `material.job.get` exposes progress, output IDs, notices and any incident reference. Engine text is bounded, redacted and treated as untrusted data.

## Sandbox scope

Every launch uses the shared `staging-only` macOS Seatbelt policy. A job may read its private staging directory and its managed install directory. The staged input is read-only. Edits write only in `out/` and `home/`, including temporary files in `home/tmp/`. Inspections write only in `home/`. A version check has no writable directory. With a custom executable, read access covers the resolved executable file.

The shared profile allows macOS runtime files, system fonts and color profiles, parent-directory metadata and specific device access. It denies network access and other program launches. The harness applies memory, disk and time budgets and refuses work when the sandbox is unavailable.

## Open questions

- MaterialCraft 0.5.0’s headless MCP file tools require names relative to the automation roots. The adapter derives those names from the harness’s absolute paths and uses a dedicated `maps/` output directory.

- The adapter and profile scope were exercised with a fake executable on Linux. Actual execution of the pinned macOS binary in Seatbelt remains to be qualified.
- External dependencies next to a loose `.sbs` file cannot be resolved from the Library. Use a self-contained `.mcraft` package for those projects.
- The engine also offers TGA, BMP, EXR and HDR. The Library currently accepts PNG, JPEG and WebP map files.

## Editor page

`/modules/materialcraft/editor` is MaterialCraft's own 0.5.0 web build, unmodified, with the chat beside it (its right-hand column shrinks with the window). The material tools page keeps its path.

- **Appearance.** Studio sets the saved appearance mode and, for light mode, the light theme slot before the iframe opens. The row tracks the editor’s saved mode. Once open, the editor stays mounted and keeps its appearance and document when Studio changes mode. A new frame applies Studio’s mode if it has changed.

- **Reload to match theme.** When the open editor no longer matches Studio, a button (or, with the setting on, the theme change itself) saves the front package to the Library, reloads and reopens it; undo history starts over. Only that package is reopened. To learn whether another has unsaved work, Studio runs Close all, which asks before closing any; Studio cancels the question and leaves every package. Close all has no shortcut of its own, so Studio adds `Ctrl+Alt+Shift+K` to the editor's `[shortcutOverrides]` before it starts, unless the owner set one. A package Studio has read and not filed also keeps the page, even if the owner has since closed it in the editor, until the Studio tab is reloaded.

- **Driving it.** No embedding mode and no page object. Studio presses Ctrl+O and answers the file picker, and presses Ctrl+S and takes the file the download would have been. `showSaveFilePicker` is hidden only during that capture, then put back.
- **AI tools.** `material.document.open|look|edit|revert|save` take a `.mcraft` or `.sbs` Library package. `edit` runs catalog commands with the MaterialCraft engine on a copy of the active package and opens the result. `look` returns a PNG rendered by `materialcraft-cli render` (no graphics card needed) and what `session.inspect` says.
- **Nothing is closed.** The edited package opens beside the earlier one, which stays in the Explorer, as `Name (2).mcraft`, `Name (3).mcraft` and so on; Studio keeps the name `Name.mcraft`. `revert` opens the earlier content again the same way.
- **`.sbs` files** are converted to `.mcraft` by the engine before they are opened, because the editor saves an `.sbs` package as a ZIP the Library does not take. Saves are `.mcraft`.
- **Home window.** It takes no shortcuts. Only when a shortcut was not taken and MaterialCraft's settings record the window as open does Studio close it (Shift+Tab, Space).

Known limits:
- MaterialCraft 0.5.0 does not read a file again when a package of that name is already open; it shows the open one (ArtCraft; to see it, open a file, change it on disk, open it again). If the owner opened a file of the same name with the editor's own Open, Studio's first open of that name shows the owner's copy. A swap checks that the edited bytes are in front and fails otherwise.
- The active package is the one Ctrl+S would save. If the owner is working in another package, the tools work on that one.
- It registers no `beforeunload` guard, also when alone (ArtCraft). Studio warns after any click or key in the editor that follows an open or save of its own.
- The editor's own Save opens the system's save dialog, or downloads where the browser has none; it does not reach the Library. Use Save to Library. Its exports likewise.
- A package never saved before, such as one from MaterialCraft's own New, cannot be saved by Studio: MaterialCraft asks where to save it, Studio closes the question and says so. **New material** in the Library menu is the way in: it runs `material.generate` with the `pbr` template and opens the result. The new package is filed in the Library as soon as it is made, and every Save to Library files another item.
