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
| `material.run_command` | write | `command_run` executes up to eight catalog steps, in order. The engine validates command-specific parameters. |

The Linux qualification created an `atomics` graph with size 32 × 16, inspected it, and baked a PNG through `outputs_export`. `graph.templates` confirmed the three template IDs. Catalog steps have byte, count, nesting, character and numeric limits before approval. The only non-path key is `text`, which the graph comment commands store literally. Hidden characters are refused there too.

## Installation and execution

- Modules offers the pinned macOS zip with size, confirmation, progress, cancellation, Remove and license notices. Linux and Windows have no installer entry or supported sandbox for this module.
- Sanaa looks for `<data folder>/engines/materialcraft/0.5.0/materialcraft-cli`. An absolute `SANAA_MATERIALCRAFT_PATH` selects a custom installation. A bad override refuses the module or edit without falling back. Sanaa never searches `PATH`. The pinned version and sandbox must pass the readiness check before Studio registers the module’s tools or workspace.
- The shared harness checks the pinned CLI version in confinement, accepting the release's build suffix. The MCP server must report the pinned version. The engine opens a private copy of the Library package and writes a new, self-contained `.mcraft` Library project for a generation or command job. It accepts `.mcraft` and `.sbs` sources. The harness validates the staged bytes and identifies the native project before launch.
- Agent writes require approval per call. `material.list_commands` searches the pinned catalog. `material.export` bakes the requested connected outputs and files PNG, JPEG or WebP maps as Library images. Each result records its source ID, normalized request and steps, operation, and engine ID and version. Generation from a template has an empty source list. Bakes default to PNG and publish maps in filename order with stable output IDs.
- `material.describe_command` explains one catalog entry. `material.job.cancel` cancels queued or running work, with approval on agent requests. `material.job.get` exposes progress, output IDs, notices and any incident reference. Engine text is bounded, redacted and treated as untrusted data.

## Sandbox scope

Every launch uses the shared `staging-only` macOS Seatbelt policy. A job may read its private staging directory and its managed install directory. The staged input is read-only. Edits write only in `out/` and `home/`, including temporary files in `home/tmp/`. Inspections write only in `home/`. A version check has no writable directory. With a custom executable, read access covers the resolved executable file.

The shared profile allows macOS runtime files, system fonts and color profiles, parent-directory metadata and specific device access. It denies network access and other program launches. The harness applies memory, disk and time budgets and refuses work when the sandbox is unavailable.

## Open questions

- MaterialCraft 0.5.0’s headless MCP file tools require names relative to the automation roots. The adapter derives those names from the harness’s absolute paths and uses a dedicated `maps/` output directory.

- The adapter and profile scope were exercised with a fake executable on Linux. Actual execution of the pinned macOS binary in Seatbelt remains to be qualified.
- External dependencies next to a loose `.sbs` file cannot be resolved from the Library. Use a self-contained `.mcraft` package for those projects.
- The engine also offers TGA, BMP, EXR and HDR. The Library currently accepts PNG, JPEG and WebP map files.
