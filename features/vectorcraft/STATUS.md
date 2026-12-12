# VectorCraft module

VectorCraft is a pinned, separately installed vector illustration engine. This part supplies the manifest, tool input contracts, command catalog and macOS CLI artifact metadata. Part 2 will supply the Craft port adapter, tool execution and module page.

## Release qualification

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

## Part 2 questions and checks

- Use the shared Craft hygiene policy once C1 lands. Keep `text` as the VectorCraft exception and retain the path, hidden-character and step-budget tests.
- Confirm the macOS binary version and qualify headless execution and confinement on macOS. Decide how discovery should present desktop-only commands and what to return when a caller runs one in a headless session.
- Wire SVG sources and results through C2. Confirm the raster MIME allow-list, the default format for command results, and how to handle conversion and export warnings before publishing an asset.
- Test that VectorCraft's pixel bounds use the Library probe's EXIF-oriented dimensions.
- Preserve Craft failures' typed message and code. Cover a 503 with its incident ID and a 422 without one when the harness and tool wiring are present.
