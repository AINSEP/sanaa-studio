# PdfCraft module

Part 1 defines the optional module, its typed tool inputs, and the pinned release. Part 2 connects it to the Craft harness and Library, and adds the module page.

## Release qualification

- The upstream Linux x86-64 archive for 0.23.2 measured 162,220,055 bytes. Its SHA-256 matched `82285d45bd9ca450ac4531328d45bb25f1a6063ce9a8ef3e80ca76578ea4857e` before extraction.
- The CLI runs headless over stdio with `mcp --automation-read-root <in> --automation-write-root <out>`. It rejects both `--headless` and `--no-gpu`. MCP initialization reported 0.23.2. The catalog records all 237 rows from `tools/call` with `command_list {}`, ordered by ID. The 77 rows with parameter schemas have an MCP tool mapping. A row with `params: null` has no such mapping.
- The macOS universal CLI ZIP matched its release size and SHA-256. It contains one top folder, `pdfcraft-cli-0.23.2-macos-universal`. Sanaa's ZIP unpacker wrote 215,107,925 bytes of files and kept the nested notices. The Sanaa artifact offers this ZIP on macOS arm64 and x64. The Linux archive supplied the catalog. Sanaa has no Linux or Windows install entry for PdfCraft yet.
- PdfCraft is available under MIT or Apache-2.0. Both checked releases carry `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`, font license files, and a nested `licenses/` directory. The Linux archive puts the notices under `share/doc/pdfcraft/`.

On Linux, `bin/pdfcraft-cli --version` exited successfully and wrote exactly these four lines to stdout, with a final newline and empty stderr.

```text
pdfcraft-cli 0.23.2
Discord: https://discord.gg/artcraft  (help and feedback)
Web:     https://getartcraft.com/apps/pdfcraft
Source:  https://github.com/storytold/pdfcraft
```

## Tool contracts

| Sanaa tool | Risk | PdfCraft registry command |
| --- | --- | --- |
| `pdf.inspect` | read | `file.properties` |
| `pdf.merge` | write | `page.combine` |
| `pdf.split` | write | `page.split`, which writes multiple PDFs to a staging directory |
| `pdf.compress` | write | `optimize.reduce` |
| `pdf.export` | write | `export.image` for PNG, JPEG or TIFF page output |
| `pdf.ocr` | write | `ocr.recognize` supplies the input reference. Sanaa requires macOS Vision. |
| `pdf.run_command` | write | Ordered registry steps for the engine's `command_run` or `command_batch` dispatcher |

The typed inputs take Library asset IDs. The harness will supply engine document IDs and staged paths. Command steps cap request size and depth, reject hidden characters, and check string values for paths and links. PdfCraft exempts the exact `text` key because the engine uses it for literal page text and OCR review corrections. The hidden-character check still applies to it.

## OCR and open questions

- The 0.23.2 OCR command schema and tagged implementation expose OCRS, Tesseract, and an automatic mode that combines them. The Linux tarball includes OCRS model files as part of the supplied release. The macOS CLI ZIP has no model files. Catalog generation queried only command metadata and OCR status and made no separate model download. The typed OCR preflight refuses outside macOS and whenever Vision is unavailable. Generic steps refuse the two registry commands that invoke PdfCraft's recognizers.
- `ocr.correct` (`ocr_review_apply`) can apply reviewed OCR text as a searchable layer. It needs a live, document-bound review handle produced by `ocr_words` and accepts corrections to existing words only. It preserves their boxes. No command in this release accepts a text layer with externally recognized words and positions. A Vision integration needs an upstream import path or a separate way to create a searchable copy before `pdf.ocr` can run.
- Part 2 needs to qualify the macOS executable and confinement on macOS, replace the local step checks with the shared Craft hygiene policy, and file split and image exports as multiple Library assets. It also needs to decide what to return when `optimize.reduce` declines to write a larger copy.
