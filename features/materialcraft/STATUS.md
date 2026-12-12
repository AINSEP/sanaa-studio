# MaterialCraft module

MaterialCraft creates procedural materials from templates and graph parameters. Part 1 provides the module manifest, input contracts, command catalog and engine pin. Part 2 will connect the Craft harness, Library and Studio page.

## Engine release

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

## Open questions for part 2

- Verify the macOS CLI's version output and headless operations in the Craft sandbox. Qualify path handling with staged package dependencies and confirm which commands the engine refuses in headless mode.
- Decide how to store authored packages and baked maps using the new Library kinds, including which output formats the Library can publish.
- Move the step hygiene onto the shared Craft policy once it is available, preserving MaterialCraft's `text` exception. Preserve typed engine failures and attach the incident ID to unexpected server errors.
