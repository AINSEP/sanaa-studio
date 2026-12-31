# FilmCraft module

FilmCraft supplements Sanaa's native FFmpeg video tools. Sanaa runs its pinned upstream CLI as a separate, unmodified program behind the shared Craft harness.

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
| `film.run_command` | Write | Stage a video sequence, apply one or more `{command, params}` steps and export. FilmCraft validates command IDs and parameter semantics. |

The typed contracts select four single-file video formats from `file.exportMedia` (H.264, ProRes, DNxHR and MJPEG). Linux CLI smoke checks probed a synthetic MP4, joined two clips in their requested order, rendered a half-second custom range with the software H.264 encoder and resized a video during ProRes export.

FilmCraft's only path-check exemption is `text`, which holds literal content in commands such as `script.importText`. It still rejects hidden characters. Every other string is checked for absolute paths, parent segments and URLs. Steps also have JSON byte, nesting and dimension limits.

## Sanaa integration

- Add FilmCraft in Modules. Studio lists the pinned macOS universal download size and license notices, asks before downloading, and shows progress, Cancel and Remove. Sanaa offers this release on macOS arm64 and x64. The upstream Linux tarball is outside Sanaa's installer and sandbox support. Windows is unavailable.
- Sanaa looks under `<data folder>/engines/filmcraft/0.21.1/filmcraft-cli`, or uses the absolute `SANAA_FILMCRAFT_PATH` if set. An invalid override, wrong version or unavailable sandbox prevents activation. Version checks expect exactly `filmcraft-cli 0.21.1`.
- The FilmCraft page inspects or transcodes Library videos and exports Library projects. The assistant can also trim, join in the supplied order, run catalog steps, and follow or cancel a job. `film.list_commands` and `film.describe_command` use the pinned catalog. `film.run_command` applies steps to a temporary sequence and files its rendered video.
- `film.export` opens a self-contained `.fcproj` or imports a supported OpenTimelineIO timeline. For OTIO, every clip must identify an available Library asset in `metadata.sanaa.assetId`. Sanaa stages those files and replaces the referenced paths before sending the project to FilmCraft. A native project with unresolved media is refused. H.264 files use MP4 and ProRes, DNxHR and Motion JPEG use MOV. Software encoding is selected, and a custom trim or export range is checked against the sequence duration.
- Validated exports go to a new Library video with ordered source IDs, normalized options and steps, and engine ID and version. The Library original is kept. Only the requested export is published. The local Library video limit applies.

## Appearance of the page

- Studio sets two of FilmCraft's own preferences on each load and on each change: `appearance.appearanceMode` (light or dark) and `appearance.highlightColor` (Studio's accent, darkened when it is too light for FilmCraft's white button text). FilmCraft's web build keeps neither between loads.
- The web build has no setting for its light greys, its font or its Discord button.
- FilmCraft keeps the full width; the chat lies over its right end, below its menu row. Controls in the top row uncovers that end.
- Under 1100 px its menu row draws over itself, so Studio draws the frame smaller (`fit` in the manifest, down to 70%). `appearance.uiScale` is not used: it is an absolute pixels-per-point value, so 75% draws at 37.5% of normal size on a 2x screen.

## Sandbox scope

- Each launch uses the shared `staging-only` macOS Seatbelt policy, disk budget, process-tree memory watch and timeout. Staged sources must leave at least one byte of the disk budget for writable job files. The sandbox denies network access, including local sockets, and only permits launching the engine itself.
- **Read.** The executable is readable. For a managed executable, the shared sandbox also permits its resolved install folder. An absolute override grants access to the executable file itself. Inspection and render jobs may also read their own staging folder. The shared system allowlist includes macOS frameworks, dyld and Cryptex libraries, shared fonts and color profiles, ICU, locale and timezone data, and specific standard devices. It permits metadata lookup for parent directories of approved paths. The Library, home, other jobs and other engine installs are outside the read scope.
- **Write.** Inspection writes are limited to `home/`. Edits and exports may write to `out/` and `home/`. The only writable device files are `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. Staged inputs are read-only. Both installer and runtime `--version` checks have no writable folder. Each session has a fresh home, temporary directory and engine data directory.

## Open questions

- Qualify the pinned macOS release under Seatbelt for codecs, rendering and filesystem behavior. Sanaa's wiring tests use a fake executable and inspect the sandbox profile. No real engine was run for this integration.
- Evaluate a future Library relink flow for native FilmCraft projects. At present, use a Library-linked OTIO timeline for external clips. Sidecars and any extra files created by catalog steps are discarded with the job.

## Editor page

`/modules/filmcraft/editor` frames FilmCraft's own 0.21.1 web build, unchanged, in its documented embedding mode (`?host=parent`). The chat sits beside it, because the timeline takes the whole width. The tools page keeps its path as "Video tools".

- **Open:** a Library video, sound or picture is imported into the open project. A saved FilmCraft project replaces the open one; its footage is given to FilmCraft first (the Library items the project was made from), and the import used for that is undone.
- **Save:** Save to Library, `film.document.save` and FilmCraft's own Save file the project as a new `.fcproj` item whose sources are the footage. Footage is not copied into it. Frames and other exports FilmCraft makes go to the Library as their own items.
- **AI edits:** `film.document.edit` runs FilmCraft's commands on the open project; `film.document.revert` takes the last one back with FilmCraft's Undo. The playhead and selection do not count as changes.

Known limits:

- FilmCraft finds footage by file name. Two different files with one name in the same editor tab, or a project whose footage FilmCraft renamed to `name (2)`, show the wrong or a missing file.
- Studio does not open another project over one with unsaved changes: it says so, and the owner saves first. FilmCraft itself replaces it without asking.
- Each new project is called `Untitled` until FilmCraft is told otherwise, so its Library item is `Untitled.fcproj`, and a second untitled project in the same session is recorded with the first one's sources.
- Opening was tried with MP4 video only; the other Library formats depend on what FilmCraft's browser build decodes.
