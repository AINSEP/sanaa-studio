---
name: pdfcraft
description: "Make focused edits to PDF pages, such as rotating or extracting them."
---

# PDFCraft

Make focused edits to PDF pages, such as rotating or extracting them. Use DesignCraft when the source layout needs rebuilding or DeckCraft when the editable slides are available.

Engine version 0.23.2. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Inspect documents, work with page order and orientation, and export page content where supported.

### Turn a sideways page

1. Open the PDF with `file.open` and identify the intended page in the document order.
2. Use `page.rotate` on that page and check the orientation of the pages around it.
3. Save a separate result with `file.save` using the output supplied by Studio.

### Make a new PDF from selected pages

1. Identify the first and last pages by visible content as printed page labels can differ from document order.
2. Use `page.extract` with the requested pages and check that the result contains them in order.
3. Open or preview the output and verify its page count.

## Words you may hear

A PDF preserves a page layout. A scanned page may contain only a picture. OCR means identifying text in that picture.

## Known limits

Search and text editing depend on the page having usable text. Some document features can change when a PDF is rewritten.
