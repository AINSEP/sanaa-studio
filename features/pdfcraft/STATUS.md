# PdfCraft module

PdfCraft 0.23.2 is an optional module for Library PDFs. The **PDF tools** page offers compression, splitting and page export. The assistant can also inspect documents, look at a page without the editor (`pdf.look`), make a PDF from Library pictures (`pdf.from_images`), merge selected files and run catalog steps. Outputs are new Library items with source asset IDs in input order, operation, normalized parameters and pinned engine version. Split and image export file their results together in the engine’s reported order. The Library applies its metadata settings on filing.

## Installation and commands

- The Modules tab offers the pinned macOS universal release with download size, confirmation, progress, cancellation, Remove and license notices. The installer checks the committed length and SHA-256 before unpacking and keeps the release's license files. Linux and Windows show that the engine is unavailable through Sanaa.
- Sanaa finds `engines/pdfcraft/0.23.2/pdfcraft-cli` under its data folder. An absolute `SANAA_PDFCRAFT_PATH` takes precedence. A custom path grants read access to the resolved executable. An invalid override makes the engine unavailable. Discovery never looks on `PATH`.
- `pdf.inspect` reads basic document properties. `pdf.merge` combines Library documents in input order with optional page ranges. `pdf.split` supports the four pinned split modes. `pdf.compress` files a new PDF when the engine writes a smaller copy and returns a refusal when it cannot. `pdf.export` files PNG or JPEG pages.
- `pdf.run_command` runs ordered headless catalog steps and saves the staged document as a new PDF. `pdf.list_commands` browses the pinned catalog and `pdf.describe_command` returns the pinned parameter schemas. `pdf.job.get` and `pdf.job.cancel` watch and stop work. The Craft path, link, character and size checks run before engine launch. The exact `text` key is literal text and still goes through character validation.
- `/modules/pdfcraft/editor` frames PdfCraft's own web build (`editor.ts`, pinned by SHA-256) with Controls | AI; the chat sits beside it. The page is opened with PdfCraft's `?host=parent` mode (`ui/document/bridge.ts`): the Library can open a PDF in it, its Save files a new Library item, and leaving with unsaved work warns.
- `pdf.document.open`, `look`, `edit`, `revert` and `save` work on the document in the editor. Edits run the headless catalog steps on a copy and swap the result in while the document is unchanged. PdfCraft takes no message for save or close, and opens posted files in a background tab, so Studio sends its own Open, Save and Close shortcuts to the editor's canvas and confirms an open by what Save hands back (a damaged PDF that PdfCraft repairs is reported as not opened); the Studio tab must be visible. `look` pictures a numbered page, not the page on screen. The `?control` channel is not used.

## Sandbox

- Version checks and PdfCraft launches for jobs and Library filing require the shared Craft macOS Seatbelt policy. Each launch can read the managed install folder or custom executable. Headless sessions also read one job's staging folder. Edits can write to `out/` and `home/`. Inspections can write to `home/`. PdfCraft's own automation roots limit command file access to `in/` for reads and `out/` for writes. Version checks have no writable folder.
- The Library page probe reads a disposable copy and can write to the probe's `home/`. Metadata cleaning reads and writes within its own filing staging folder. Both use the module's verified launcher.
- The policy allows the macOS system runtime files required for launch and rendering, including frameworks, dynamic libraries and caches, fonts, color profiles, ICU, locale and time-zone data. It also allows specific device reads and parent metadata needed to resolve allowed paths. Writes outside the folders above are limited to `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. Network access and execution of other programs are denied. Craft applies time, process-tree memory and disk limits and limits active inspections to two.

## Open questions

- `pdf.ocr` refuses as unavailable. The pinned engine supplies OCRS and Tesseract APIs and lacks an import path for text and coordinates recognized by macOS Vision. Generic recognition commands are refused. The integration downloads no OCR models.
- The Library supports PNG and JPEG for PDF page exports. A TIFF request returns a refusal with the supported formats.
- Fake-engine tests cover job routing and sandbox scope. The pinned Mac binary was left unrun. Compatibility with the restricted profile on macOS remains to be verified. Linux and Windows need a supported build and an OS sandbox.
