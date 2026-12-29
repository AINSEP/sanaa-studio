---
name: designcraft
description: "Lay out brochures, reports and other documents with carefully arranged pages."
---

# DesignCraft

Lay out brochures, reports and other documents with carefully arranged pages. Use DeckCraft for slides or PDFCraft for small changes to an existing PDF.

Engine version 0.23.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use pages, frames and text threading to lay out longer documents. Export a PDF for review or print.

### Lay out a one-page handout

1. Start a page with `file.new` at the requested paper size.
2. Use `frame.create` for the headline and body areas. Keep a clear reading order and leave a margin around the page.
3. Use `document.inspect` to check placement, then `file.exportPdf` and inspect the output at page size.

### Make text continue into a second box

1. Create a receiving frame, on a new page if needed using `layout.pages.insert`.
2. Use `text.thread` from the first frame to the receiving frame.
3. Read the result in order and check for missing or hidden lines before saving with `file.saveAs`.

## Words you may hear

A frame is a box for text or pictures. Threading links text boxes so a story flows between them. Overset text is text beyond the available space.

## Known limits

A font substitution can change line breaks. Inspect the PDF after export, especially at page boundaries.
