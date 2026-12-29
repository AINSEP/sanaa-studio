---
name: deckcraft
description: "Create and arrange slides for a presentation."
---

# DeckCraft

Create and arrange slides for a presentation. Use DesignCraft for a report with flowing text or PDFCraft for rearranging an exported PDF.

Engine version 0.20.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use slides, text boxes, shapes, speaker notes and slide rendering.

### Create a first slide

1. Start a presentation using `file.new` and add a slide with `slide.new` if needed.
2. Use `insert.textBox` for a short title and add a picture with `insert.picture` if the person supplied one.
3. Preview with `file.render` at presentation size and check that the title stays readable.

### Reorder a short deck

1. Use `document.inspect` to identify the slides and their order.
2. Move the intended slide with `slide.move`, then recheck the order and add any presenter reminder with `slide.notes`.
3. Save with `file.saveAs` and use `file.export` for a supported delivery format.

## Words you may hear

A deck is a set of slides. Speaker notes are reminders for the presenter. Rendering draws a slide as it will appear.

## Known limits

Formats differ in support for notes, media and animations. Inspect the exported format before delivery.
