# FigCraft module

FigCraft 0.20.0 is the pinned UI design engine. Sanaa will run the upstream CLI as a separate program through the Craft harness. This part supplies the module data and input schemas.

## Release verification

- Both release downloads matched their expected sizes and SHA-256 digests in `SHA256SUMS.txt`. The macOS universal CLI zip expands to 241,412,168 bytes in one top folder, `figcraft-cli-0.20.0-macos-universal`. The Sanaa artifact offers macOS on Apple silicon and Intel. The Linux build was used for catalog generation.
- On Linux x86-64, `--version` printed `figcraft-cli 0.20.0` followed by a newline. The macOS executable was inspected in its archive.
- The Linux CLI served MCP over stdio using `mcp --headless --automation-read-root <in> --automation-write-root <out>`. Its `mcp --help` lists both automation roots. Headless mode runs without a window.
- Headless MCP `list_commands` with `brief: false` returned 716 commands. The response is text. Each full row was matched against `figcraft-cli commands --json` from the same verified binary before copying its ID, label and parameter text into `catalog/0.20.0.json` in ID order.
- Both archives carry `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE`. FigCraft is offered under MIT or Apache-2.0. The release also carries `OFL-*.txt` notices for its bundled SIL Open Font License 1.1 fonts.

## Tool inputs

| Tool | Risk | Input |
| --- | --- | --- |
| `fig.inspect` | read | A Library asset ID and optional layer, scope and tree controls from `inspect.designContext`. |
| `fig.export` | write | A Library asset ID, a fresh result ID, a format and optional rendering controls from `file.export`. |
| `fig.convert` | write | A Library asset ID, a fresh result ID and an output format. The catalog documents opening a file, saving `.figcraft` and exporting interchange and rendered formats. The CLI has a dedicated `convert` subcommand with additional `.json` output. It accepts `--strict` for `.figcraft`, `.fig` and `.penpot`. |
| `fig.run_command` | write | A Library asset ID, a fresh result ID and up to eight `{command, params}` steps. The schema checks paths, hidden characters, size and nesting before approval. `text` and `characters` are literal layer content in `node.create` or `node.set`. FigCraft checks the meaning of each command and parameter. |

## Open questions for part 2

- Register `.figcraft` with `application/x-figcraft` in the Library. This is the MIME type declared by the Linux release. Confirm which conversion and export outputs can be published under the new Library kinds.
- Qualify the pinned macOS CLI under the shared harness. Verify that inspection is read-only, exports and conversions write only to staging, and executed steps publish a fresh native design. Confirm which commands need GUI or network access and how the confined engine reports those refusals.
- Verify typed error codes and messages through dispatch, including an incident ID on 5xx failures. Image probes in the shared harness need to report EXIF-oriented dimensions for imported images.
