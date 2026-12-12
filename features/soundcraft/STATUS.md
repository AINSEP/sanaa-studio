# SoundCraft module

SoundCraft edits Library audio using storytold's DAW. This part defines the catalog, pinned release metadata, manifest and tool inputs. Part 2 will connect them to the Craft harness (C1), Library kinds (C2) and the Modules page. Sanaa will run the pinned engine unmodified as a separate program. For video input, Sanaa extracts the audio with its own FFmpeg and gives SoundCraft only the audio.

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

## Open questions for part 2

- Apply C1's shared hygiene when it lands. Check sandbox and runtime budgets against native plug-in discovery, session media and rendered audio. Keep typed failure messages and codes, and include the incident ID for a 5xx.
- Confirm the macOS CLI version and headless catalog on both supported architectures and verify the published archive through the Sanaa installer.
- Decide which C2 Library kinds will back saved sessions and rendered audio, how staged source tracks and clips are presented to callers, and how output format is chosen when a catalog request omits it.
