# DeckCraft module

DeckCraft edits slide presentations. This package defines the module listing, four tool inputs, and the engine artifact for macOS. Part 2 connects these definitions to the shared Craft harness (C1) and the new Library kinds (C2), and adds the module page.

## Engine release

- Upstream [DeckCraft v0.20.0](https://github.com/storytold/deckcraft/releases/tag/v0.20.0) is pinned and runs as a separate, unmodified program. The verified Linux CLI printed exactly `deckcraft-cli 0.20.0` with `--version`.
- `deckcraft-cli mcp --automation-read-root <dir> --automation-write-root <dir>` starts the in-process, headless DeckCraft engine over stdio. Headless mode is the default when launched without `--connect`. The MCP server identifies itself as `deckcraft` at version `0.20.0`. The CLI uses neither PhotoCraft flag, `--headless` or `--no-gpu`.
- The 331 catalog rows came from an unfiltered MCP `list_commands` call to the Linux CLI. The same session added a slide with `slide.new`, inspected the deck with `document.inspect`, and wrote a PDF with `file.export` into the supplied write root.
- Both archives matched the byte lengths and SHA-256 digests in the task. Both digests also matched the release's `SHA256SUMS.txt`. The macOS universal CLI archive contains one folder, `deckcraft-cli-0.20.0-macos-universal`, and its files total 193,776,227 bytes unpacked. Sanaa's installer data offers macOS arm64 and x64. The Linux release was used for catalog generation and the smoke check.
- DeckCraft is available under MIT or Apache-2.0. Both archives include `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, and the bundled fonts' `OFL-*.txt` license files. The macOS archive keeps these beside the CLI. The Linux archive keeps them under `share/doc/deckcraft/`.

## Tool inputs

- `deck.inspect` reads a Library presentation through `document.inspect`.
- `deck.export` takes the PDF options from `file.export`. Sanaa supplies the output path.
- `deck.add_slide` takes the layout name or kind, insertion index, title and body from `slide.new`.
- `deck.run_command` takes one to eight `{command, params}` steps. The catalog documents commands. The engine validates command IDs and parameter meanings. Sanaa checks JSON size and depth, numeric limits, hidden characters and path-like strings before dispatch. The free-text keys `text`, `title` and `body` allow literal paths and URLs in presentation copy and still reject hidden characters.

## Open questions for part 2

- Which Library presentation formats can round-trip through the adapter, and which format should an edited copy keep?
- How will the adapter stage additional Library assets for catalog commands that accept paths? The tool inputs reserve typed file placement for the host.
- How will the shared harness validate and publish PDFs, enforce process budgets, and preserve typed failures and incident IDs?
- Verify the macOS CLI launch and PDF export through the installer and harness on macOS.
- Use C1's shared command hygiene when it lands, retaining DeckCraft's explicit free-text keys.
