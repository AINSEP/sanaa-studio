# SoundCraft module

SoundCraft is an optional module for inspecting, trimming, mixing and exporting Library audio. Its Studio page applies track volume and exports WAV from audio or video. Sanaa extracts the first audio stream under Craft confinement and removes the staged video before giving SoundCraft the validated WAV. Audio files are copied into staging.

## In Studio

- The Modules tab offers the pinned 0.21.0 universal macOS ZIP for Apple Silicon and Intel Macs, with its download size, confirmation, progress, cancellation, removal and upstream notices. Sanaa shows the engine as unavailable on Linux and Windows.
- Sanaa finds `<data folder>/engines/soundcraft/0.21.0/soundcraft-cli` or uses the absolute `SANAA_SOUNDCRAFT_PATH` override. A bad override fails closed. The program must report `soundcraft-cli 0.21.0` with any build suffix separated by whitespace. A missing executable leaves the tools and page inactive.
- Each job imports one staged source into a fresh session. `sound.inspect` defaults to full session details, including the engine's track and clip IDs. Write jobs initially select the imported track. Typed trim bounces the resulting clip range. Trim, mix and catalog jobs default to WAV. Direct export supports WAV, AIFF and FLAC.
- A mono sound stays mono at its own level. Engine 0.21.0 has a stereo main output with a -3 dB centre pan law and no setting for either, so for one centred mono track of mono sound Studio bounces from a mono bus it adds in the job (`apps/server/src/adapters/soundcraft/mono.ts`). Stereo sounds, panned or sent tracks, several tracks, a named `source` bus and `fold_down` are bounced as the engine mixes them. The editor page's own Bounce Mix is the engine's and still applies the pan law. A gain that takes a mono sound past full scale now clips, as it already did for stereo.
- Completed edits file a new Library audio asset with the source ID, operation, normalized parameters and engine ID and version. The original stays intact. Read and cancel jobs with `sound.job.get` and `sound.job.cancel`. Browse the pinned catalog with `sound.list_commands` and `sound.describe_command`.
- The shared Craft hygiene applies path checks to strings under every parameter except `text`, which holds literal content. Hidden characters, links in path parameters, absolute paths and parent traversal are refused. A typed failure preserves its code and message. A 5xx also records an incident ID.

## Engine 0.21.0

- The verified Linux x86-64 release prints `soundcraft-cli 0.21.0 (linux x86_64)` to stdout with a trailing newline for `--version`. The CLI from the macOS zip still needs a native launch check.
- `soundcraft-cli mcp --automation-read-root <in> --automation-write-root <out>` starts the in-process headless engine over stdin and stdout without a window or an audio device. The Linux binary's `mcp --help` lists the two roots and optional `--demo` or `--connect`. Plain `mcp` selects headless mode. Its MCP server identifies itself as `soundcraft` version `0.21.0`.
- The committed catalog contains all 485 rows that headless MCP `list_commands` returned without a filter, including commands disabled in the starting session. It preserves the engine's IDs, labels and parameter docs and sorts by ID. Session state and the headless backend still determine whether a command can run.
- The macOS universal zip passed the checksum and archive integrity checks. Its single top folder is `soundcraft-cli-0.21.0-macos-universal` and its files total 25,484,845 unpacked bytes. Sanaa declares install artifacts for macOS arm64 and x64. The upstream Linux tarball was used for catalog generation and qualification.
- SoundCraft is available under MIT or Apache-2.0. Both verified archives contain `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE` and `ATTRIBUTION.md`. The notices include bundled third-party material and its licenses.

## Tool contracts

| Tool | Risk | Engine command | Inputs |
| --- | --- | --- | --- |
| `sound.inspect` | read | `session.inspect` | Library asset and optional summary or full detail. |
| `sound.trim` | write | `edit.trim_clip` | Clip ID and at least one edge. Positions take samples, seconds or a SoundCraft time string. |
| `sound.mix` | write | `mix.volume` | Track IDs or names (optional for the current selection) and either absolute dB or a relative `delta_db`. |
| `sound.export` | write | `file.bounce_mix` | WAV, AIFF or FLAC, with optional bit depth, range, source bus, normalization, dither and stereo fold-down. Sanaa supplies the staged output path. |
| `sound.run_command` | write | MCP `execute` for each step | One to eight catalog steps in order and an optional output format. |

Write requests identify the source Library asset and the edit by UUID. Catalog steps limit nesting and UTF-8 size and check parameter names, values and command IDs for hidden characters. The `text` key can hold literal text that quotes paths or links. Names and other parameter keys are checked for absolute paths, parent path segments and links. A Linux headless smoke test imported a generated WAV, inspected the session, trimmed a clip, changed track volume and bounced a 24-bit WAV using the mapped commands.

## Sandbox scope

The shared Craft harness uses macOS Seatbelt with the staging-only policy for the installer version check, the installed version check and every job. A missing launcher or rejected profile makes the engine unavailable. Job processes receive an empty PATH and a private home and temporary directory.

- The engine can read its executable, its installed release directory and the current job's staging directory. An override grants access to the executable file itself. During version checks there is no job staging.
- The profile also allows reads of selected macOS runtime files, including system frameworks, dyld and its cache, system Cryptexes, fonts, ColorSync, locale and time-zone data, entropy devices, and the metadata needed to resolve permitted paths.
- A write job may write to staging's `out/` and `home/`. An inspection may write to `home/`. Every launch can write to `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. A version check has no writable directory.
- Headless automation uses the job's `in/` and `out/` roots, and the sandbox denies network access. The shared process runner applies the timeout and monitors memory and writable disk space.

## Open questions

- Qualify native startup, sandbox enforcement and representative jobs on both supported Mac architectures. This change verifies wiring and the generated sandbox scope with fake executables and checks the published ZIP and notices without running the real engine.
- Decide whether a later workflow should save editable SoundCraft sessions alongside bounced audio.

## Editor page

`/modules/soundcraft/editor` frames SoundCraft's own 0.21.0 web build, unchanged, with `?empty` (no demo session). The chat sits beside it: the build's right-hand column, the clip list, is narrower than the chat. The tools page keeps its path as "Audio tools".

The editor is drawn at 0.7 of normal size. Its toolbar needs about 1266 of its own pixels for all the transport buttons, so in a narrower window it shrinks further to keep them, down to 0.6, without reloading. In a window narrower than that floor allows (about 1160 pixels with the chat open) the toolbar is cut off.

- **Open:** a Library sound, or a video's sound, is dropped on the editor as the owner would drop a file, and joins the open session on a new track. A saved session (`.scraftz`) opens with its sound in it.
- **Save:** Save to Library and `sound.document.save` file the session as a new `.scraftz` item, sound included, with the Library sounds it came from as sources, using the download SoundCraft offers on Save As.
- **AI edits:** `sound.document.edit` runs SoundCraft's commands on the open session; `sound.document.revert` takes the last one back with its Undo.

Known limits:

- Studio does not open another session over one with unsaved changes: it says so, and the owner saves first. SoundCraft itself asks; if its question is showing, the tool reports that and the owner answers it in the editor.
- Its own Save (Ctrl+S) downloads a file, as it does alone: SoundCraft hands nothing to the page that frames it. Studio learns of changes made by hand from the history, after a click or key press.
- Exports such as Bounce Mix download to the computer, not into the Library.
- `file.import_audio` and other commands that take a path do not work in the browser build.
