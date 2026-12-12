# AniCraft module

AniCraft is storytold's 2D animation engine. Sanaa runs the pinned, unmodified CLI as a separate program behind the Craft harness.

## Release qualification

- The Linux x86-64 build prints exactly `anicraft-cli 0.3.0` from `--version`. Its archive and the macOS universal CLI zip matched their byte counts and the digests in the release's `SHA256SUMS.txt`.
- `anicraft-cli mcp` runs headlessly over stdio by default. It requires `--automation-read-root` and `--automation-write-root`. The `--bridge` option connects to a running desktop app. The MCP `initialize` response identifies the server as `anicraft` version `0.3.0`. `anicraft_commands` returned all 406 rows in `catalog/0.3.0.json`.
- The macOS zip passed `unzip -t` and contains 58,944,773 unpacked bytes under `anicraft-cli-0.3.0-macos-universal/`. Sanaa's install declaration covers both macOS architectures. The Linux build was used for catalog generation and smoke checks.
- Both archives ship `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md` and SIL Open Font License files for bundled fonts. The Linux notices live under `share/doc/anicraft/`, and the macOS notices sit beside `anicraft-cli`. Upstream offers AniCraft under MIT or Apache-2.0. Its notice also identifies the unmodified MPL-2.0 Symphonia dependency and IJG portions of JPEG encoding.

## Tool contracts

| Tool | Risk | Engine command and input |
| --- | --- | --- |
| `anim.inspect` | read | `doc.info` has no engine parameters. The tool takes a Library asset ID. |
| `anim.export` | write | Takes a source asset ID, a new asset ID and format-specific options for PNG, GIF, APNG or animated WebP. Sanaa supplies the staged output path. |
| `anim.run_command` | write | Takes a source asset ID, a new asset ID and 1–8 catalog steps in execution order. AniCraft validates command-specific parameters. |

Export frames are zero-based. PNG takes a scene frame. Animated exports take a movie frame range. The typed exports cap the requested scale at 4×. `text` is the free-text exception for literal stage content, and hidden-character checks still apply. `name` can form a filename in commands such as template saving and receives the same path checks as other parameters.

On Linux, `doc.info` and the four typed export commands succeeded through MCP on the built-in sample. GIF accepts a boolean `loop`, while APNG and WebP accept a boolean or a count from 0 to 65,535.

## Sanaa integration

- Add AniCraft in Modules. Studio lists the pinned macOS universal download size and license notices, asks before downloading, and shows progress, Cancel and Remove. Sanaa offers this release on macOS arm64 and x64. The upstream Linux build is outside Sanaa's installer and sandbox support. Windows is unavailable.
- Sanaa looks under `<data folder>/engines/anicraft/0.3.0/anicraft-cli`, or uses the absolute `SANAA_ANICRAFT_PATH` if set. An invalid override, wrong version or unavailable sandbox prevents activation. Version checks expect exactly `anicraft-cli 0.3.0`.
- Import `.anicraft` documents into the Library and use the AniCraft page to inspect or export them. `anim.export` files a PNG frame or an animated GIF, PNG or WebP in the existing Library image kind. `anim.run_command` opens a staged document, applies the steps in order and saves a new editable `.anicraft` item in the existing project kind. It files the edited document only. Other files produced by commands are discarded with staging.
- Agent writes need owner approval. `anim.list_commands` and `anim.describe_command` use the pinned catalog. Jobs report progress, support cancellation and file new items with source IDs, normalized options and steps, and engine ID and version. The Library original is kept.

## Sandbox scope

- Each launch uses the shared `staging-only` macOS Seatbelt policy, disk budget, process-tree memory watch and timeout. Staged sources must leave at least one byte of the disk budget for writable job files. The sandbox denies network access, including local sockets, and only permits launching the engine itself.
- **Read.** The executable is readable. For a managed executable, the shared sandbox also permits its resolved install folder. An absolute override grants access to the executable file itself. Inspection and export jobs may also read their own staging folder. The shared system allowlist includes macOS frameworks, dyld and Cryptex libraries, shared fonts and color profiles, ICU, locale and timezone data, and specific standard devices. It permits metadata lookup for parent directories of approved paths. The Library, home, other jobs and other engine installs are outside the read scope. The engine's own automation read root is the staged `in/` folder.
- **Write.** Inspection writes are limited to `home/`. Edits and exports may write to `out/` and `home/`. The only writable device files are `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. Staged inputs are read-only. Both installer and runtime `--version` checks have no writable folder. AniCraft’s automation write root is `out/`. The inspection sandbox still prevents writes there.

## Open questions

- Qualify the pinned macOS release under Seatbelt, including font fallback, animations and large documents. Sanaa's wiring tests use a fake executable and inspect the sandbox profile. No real engine was run for this integration.
- Decide whether to support authorizing and staging external animation references. Commands that require programs like FFmpeg cannot start them from this sandbox.
