# DesignCraft module

## Verified release

- Sanaa pins the upstream macOS universal CLI archive for DesignCraft 0.22.0. Its SHA-256 matches the release's `SHA256SUMS.txt`. The zip holds 246,810,585 bytes of uncompressed files in `designcraft-cli-0.22.0-macos-universal/`. Sanaa's install metadata covers both macOS architectures.
- The Linux x86_64 release tarball was verified against its published SHA-256 before extraction. Its `bin/designcraft-cli --version` prints exactly `designcraft-cli 0.22.0`. Sanaa uses this build for catalog generation and qualification. Linux and Windows installs are outside this module's download offer.
- `designcraft-cli mcp --automation-read-root <in> --automation-write-root <out>` starts the headless in-process server over stdio. The CLI help describes these flags. Headless is the default without `--connect`. DesignCraft does not require PhotoCraft's `--headless` or `--no-gpu` flags.
- MCP initialization reported server `designcraft`, version `0.22.0`. MCP `list_commands` with `enabledOnly: false` returned 570 rows, including commands disabled in the starting document. The catalog keeps each row's ID, label and parameter documentation.
- Both archives contain `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE`. DesignCraft is dual-licensed under MIT or Apache-2.0 at the recipient's option. `NOTICE` credits third-party assets and their licenses. Both archives include 13 `OFL-*.txt` notices for bundled fonts.

## Tool contracts

- `design.inspect` reads a Library asset via the catalog's `file.open` and `document.inspect`.
- `design.export` writes a PDF via `file.exportPdf`. Its page selections use 1-based positions. The host supplies the output path.
- `design.convert` uses `file.open` and `file.saveAs` to convert to native DesignCraft or IDML. For IDML, the caller must opt in to losing features that IDML cannot represent.
- `design.run_command` takes one to eight catalog steps and targets a new native DesignCraft project. The contracts bound step count, size, depth and path-like strings. DesignCraft validates each command's own parameters. The only path exemption is `text`, which `frame.create` and `text.insert` use for literal story content. Hidden characters are refused there too.
- The Linux CLI was exercised headlessly with a generated two-page project. It opened and inspected the native file, exported the first page to PDF, and converted native to IDML and back.

## Library and part 2

- A project uses `.designcraft`. The generated project is a ZIP with a `mimetype` member of `application/vnd.designcraft+zip`. Use that MIME for the Library kind in C2. The Linux desktop package also maps the extension to `application/x-designcraft`.
- Part 2 will wire the contracts to the Craft harness, Library and module page. Qualify the macOS binary in the harness sandbox, including reads of linked images and document fonts, output checks and cancellation.
- Confirm how the adapter stages or reports missing linked assets, and which imported formats the Library can supply. The engine's `file.open` row also describes `.indd` and `.indt` import, which was outside the Linux smoke test.
- Move the command hygiene checks onto the shared C1 policy when it lands. Part 2 should verify that engine failures retain their typed code and message, with an incident ID for 5xx failures. Check any image probe used on export or preview with EXIF-oriented dimensions.
