# TextureCraft module

**Pinned release: 0.7.4** (2026-12-22, from 0.7.3). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 6 commands added, none removed. Notes below that name 0.7.3 were made with that release. The macOS program has not been run at 0.7.4.

TextureCraft is an optional Sanaa module for 3D texture painting. Its Studio page generates a project on a built-in mesh and exports PNG maps from a Library TextureCraft project.

## In Studio

- The Modules tab offers the pinned 0.7.3 universal macOS ZIP for Apple Silicon and Intel Macs, with its download size, confirmation, progress, cancellation, removal and upstream notices. Sanaa shows the engine as unavailable on Linux and Windows.
- Sanaa finds `<data folder>/engines/texturecraft/0.7.4/texturecraft-cli` or uses the absolute `SANAA_TEXTURECRAFT_PATH` override. A bad override fails closed. The program must report `texturecraft-cli 0.7.3` with any build suffix separated by whitespace. A missing executable leaves the tools and page inactive.
- `texture.generate` files an editable `.tcraft` asset under the Library's project kind. It has no Library source because the mesh is built into the engine. `texture.inspect`, `texture.export` and `texture.run_command` work on a staged copy of a Library TextureCraft project.
- `texture.run_command` saves a new project by default. Choosing PNG, JPEG or WebP exports each raster map as a separate Library image, as `texture.export` does. Each output records source IDs, operation, normalized parameters and engine ID and version. Read and cancel jobs with `texture.job.get` and `texture.job.cancel`. Browse the pinned catalog with `texture.list_commands` and `texture.describe_command`.
- The shared Craft hygiene applies path checks to strings under every parameter except `text`, used by `resource.text` for literal content. Hidden characters are still refused there. Names and presets keep path checks. A typed failure preserves its code and message. A 5xx also records an incident ID.

## Pinned engine

- Version 0.7.3. The verified Linux x86_64 build prints exactly `texturecraft-cli 0.7.3 (ba45386 2026-12-10)` for `--version`. The macOS CLI still needs a runtime check.
- The Linux CLI supports headless MCP over stdio. Run `texturecraft-cli mcp --headless --read-root <in> --write-root <out> --no-prefs --gpu-raytracing false`. The root flags also accept the `--automation-read-root` and `--automation-write-root` spellings. The CLI has no `--no-gpu` flag. The `--gpu-raytracing false` flag disables GPU ray casting.
- The Linux archive matched its 71,245,679-byte size and SHA-256 in the task and the release's `SHA256SUMS.txt` before extraction. MCP identified itself as `texturecraft` 0.7.3. An unfiltered `command_list` returned all 251 rows in the committed catalog, including commands the engine lists but refuses in automation.
- The macOS universal CLI ZIP matched its 28,866,820-byte size and SHA-256. Its single top folder is `texturecraft-cli-0.7.3-macos-universal` and its files total 76,113,029 bytes uncompressed. Sanaa's artifact points to this ZIP for both Mac architectures. The upstream Linux build was used to qualify the catalog. Sanaa's artifact offers neither Linux nor Windows.
- TextureCraft is licensed MIT or Apache-2.0 at the user's option. Both inspected releases ship `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`, and the SIL Open Font License texts `OFL-inter.txt`, `OFL-biz-ud-pgothic.txt` and `OFL-noto-sans-cjk-sc.txt`. [Upstream v0.7.3 release](https://github.com/storytold/texturecraft/releases/tag/v0.7.3)

## Inputs

| Tool | Risk | Engine operation |
| --- | --- | --- |
| `texture.inspect` | read | `project.inspect` has no engine parameters. The caller gives a Library asset ID. |
| `texture.generate` | write | `project.new` accepts a built-in mesh, power-of-two resolution, name, UV tiles flag and template name. |
| `texture.export` | write | `file.exportTextures` provides the catalog parameters. On MCP, `textures_export` performs the write inside the configured root. The caller supplies raster options and Sanaa supplies the directory. |
| `texture.run_command` | write | Ordered catalog steps with JSON parameters. The contract limits byte size, depth, hidden characters, paths and numeric sizes. The engine validates each command and its parameters. |

A sequential smoke test in the Linux MCP session created a plane at 128 × 128, inspected it, added a fill layer and exported PNG, JPEG and WebP texture maps. Direct `command_run` on `file.exportTextures` returned the expected automation refusal and directed callers to `textures_export`. The latter accepts one set index or `all`, and the input contract uses that subset.

The free-text exception covers `text` because `resource.text` rasterizes it as characters. Hidden characters are still refused there. Names can identify resources and presets, so they retain path checks. The OS sandbox enforces the file boundary.

## Sandbox scope

The shared Craft harness uses macOS Seatbelt with the staging-only policy for the installer version check, the installed version check and every job. A missing launcher or rejected profile makes the engine unavailable. Job processes receive an empty PATH and a private home and temporary directory.

- The engine can read its executable, its installed release directory and the current job's staging directory. An override grants access to the executable file itself. During version checks there is no job staging.
- The profile also allows reads of selected macOS runtime files, including system frameworks, dyld and its cache, system Cryptexes, fonts, ColorSync, locale and time-zone data, entropy devices, and the metadata needed to resolve permitted paths.
- A write job may write to staging's `out/` and `home/`. An inspection may write to `home/`. Every launch can write to `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. A version check has no writable directory.
- Headless automation uses the job's `in/` and `out/` roots, and the sandbox denies network access. The shared process runner applies the timeout and monitors memory and writable disk space.

TextureCraft 0.7.3 can refuse an absolute output path in workspace mode. When it does, Sanaa retries with the same host-chosen name relative to the explicit write root and validates the result in `out/`.

## Open questions

- Qualify native startup, sandbox enforcement and representative jobs on both supported Mac architectures. This change verifies wiring and the generated sandbox scope with fake executables and checks the published ZIP and notices without running the real engine.
- Qualify representative texture presets, multi-tile projects and CPU-only headless rendering under the Mac sandbox.

## Editor page

`/modules/texturecraft/editor` is TextureCraft's own 0.7.4 web build, unmodified, with the chat beside it: a chat over its right-hand panels would cover the strip of buttons to their right. The texture tools page keeps its path.

- **Appearance.** Studio sets the saved interface brightness before the iframe opens. A fresh profile gets the required default layout fields along with brightness. The row tracks the editor’s saved mode. Once open, the editor stays mounted and keeps its appearance and document when Studio changes mode. A new frame applies Studio’s mode if it has changed.

- **Reload to match theme.** When the open editor no longer matches Studio, a button (or, with the setting on, the theme change itself) saves the project to the Library, reloads and reopens it; undo history starts over. It stays as it is while TextureCraft reports unsaved work newer than that save, or does not answer Ctrl+S (an open dialog, or no project).

- **Driving it.** No embedding mode and no page object. Studio presses Ctrl+O and answers the file picker, and presses Ctrl+S and takes the file the download would have been.
- **AI tools.** `texture.document.open|look|edit|revert|save` take a `.tcraft` Library project. `edit` runs catalog commands with the TextureCraft engine on a copy of the open project and opens the result in its place; the editor's own undo history starts over. `look` returns a PNG of the mesh from `texturecraft-cli render --samples 16 --cpu` (no graphics card needed) and what `project.inspect` says.
- **Unsaved work.** TextureCraft reports it. Studio never replaces a project with unsaved work: `open` says to save it first. An AI edit saves it first, so nothing is lost.
- **Names.** TextureCraft names a saved file after the project inside it, so Studio downloads once after each open to learn that name and keeps the Library file's name. This shows one "Downloaded" notice in the editor.

Known limits:
- The editor holds one project. If the owner opens another one with the editor's own Open whose project has the same internal name (every built-in cube is `cube`), Studio takes it for the file it opened and records that file as the source of a save.
- Its "Unsaved Changes" dialog cannot be answered with "Don't save" from the keyboard (ArtCraft; paint, then Ctrl+F4).
- The editor's own Save and exports download in the browser, as they do when it runs alone. They do not reach the Library; use Save to Library.
- On a computer without WebGPU it shows its own warning bar, which its close button dismisses until the next load.
