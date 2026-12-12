# AniCraft module

AniCraft is storytold's 2D animation engine. Sanaa will run the pinned, unmodified CLI as a separate program behind the Craft harness.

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

## Open questions for part 2

- Confirm the proposed `anim` tool namespace.
- Confirm which exports the new Library kinds can publish and how a command job should file the edited document and any generated files.
- Qualify the macOS CLI and sandbox, including file staging and budgets. Decide when to offer Linux and Windows installation in Sanaa.
- Adopt the shared Craft hygiene with AniCraft's `text` exception and retain typed failures and incident IDs when wiring the adapter, tools and module page.
