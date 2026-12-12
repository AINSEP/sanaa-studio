# FilmCraft module

FilmCraft supplements Sanaa's native FFmpeg video tools. Sanaa will run the pinned upstream CLI as a separate, unmodified program. This part defines the manifest, inputs, engine artifact and catalog. Part 2 connects the adapter, tools and module page through the shared Craft harness and Library kinds.

## Engine and catalog

- Version 0.21.1. On the verified Linux release, `--version` prints exactly `filmcraft-cli 0.21.1` followed by a newline.
- `filmcraft-cli mcp` opens a headless session over stdio when run without `--bridge`. The CLI rejects PhotoCraft's `--headless`, `--no-gpu`, `--automation-read-root` and `--automation-write-root` flags. It accepts `--data-dir` before `mcp`.
- [catalog/0.21.1.json](catalog/0.21.1.json) contains the 748 rows returned by `command_list` with `enabled_only: false` in that headless session. Each row preserves the engine's ID, label and parameter documentation. The catalog includes commands that were disabled in the empty session.
- Both the Linux tarball and macOS universal CLI zip matched their release sizes and SHA-256 digests. The macOS zip unpacks to 194,177,651 bytes in `filmcraft-cli-0.21.1-macos-universal/`. Sanaa declares installer builds for macOS arm64 and x64. The upstream Linux build was used to generate the catalog.
- FilmCraft is available under MIT or Apache-2.0 at the recipient's option. Both archives contain `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE`, plus separate `OFL-*.txt` files for bundled font families. [Upstream release](https://github.com/storytold/filmcraft/releases/tag/v0.21.1)

## Tool inputs

Write calls supply a fresh result ID. The host stages source assets and chooses the output path.

| Tool | Risk | Engine operation |
| --- | --- | --- |
| `film.inspect` | Read | Inspect a staged video with `file.mediaPropertiesFile`. |
| `film.trim` | Write | Import the video into a private sequence and use `file.exportMedia` with a custom range in seconds. |
| `film.concat` | Write | Import 2 to 32 Library videos, pass their item IDs in order to `file.newSequenceFromClip`, then export. |
| `film.transcode` | Write | Export a private single-source sequence with the requested format and optional encoding fields from `file.exportMedia`. |
| `film.export` | Write | Export a sequence of a Library project. The engine can use the active sequence or a supplied sequence ID. |
| `film.run_command` | Write | Stage a video sequence, apply 1 to 8 `{command, params}` steps and export. FilmCraft validates command IDs and parameter semantics. |

The typed contracts select four single-file video formats from `file.exportMedia` (H.264, ProRes, DNxHR and MJPEG). Linux CLI smoke checks probed a synthetic MP4, joined two clips in their requested order, rendered a half-second custom range with the software H.264 encoder and resized a video during ProRes export.

FilmCraft's only path-check exemption is `text`, which holds literal content in commands such as `script.importText`. It still rejects hidden characters. Every other string is checked for absolute paths, parent segments and URLs. Steps also have JSON byte, nesting and dimension limits.

## Open questions for part 2

- Qualify macOS headless rendering and export inside the Craft harness. FilmCraft exposes file-oriented commands in headless mode, so test filesystem and network confinement for every invocation, including project media links.
- Verify codec and container choices, optional encoding fields, range bounds against the loaded sequence and output validation before publishing to the Library.
- Switch step validation to the shared Craft hygiene when C1 lands. Verify that adapter failures preserve their typed code and message and that server incidents add an incident ID only for 5xx failures.
