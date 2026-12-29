---
name: vectorcraft
description: "Draw logos, icons and illustrations that stay sharp at any size."
---

# VectorCraft

Draw logos, icons and illustrations that stay sharp at any size. Use PhotoCraft for changing the tiny dots of a photo, or FigCraft for a screen mockup.

Engine version 0.27.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use artboards to organize artwork, shape tools for clean outlines and export for a shareable drawing.

### Make a simple icon

1. Set up the icon area with `artboard.new`.
2. Build the mark from `shape.rectangle` and `shape.ellipse`. Check that the shapes have consistent margins and that the mark reads at a small size.
3. Use `document.export` with a format suitable for how the icon will be used.

### Make a second size or layout

1. Use `document.inspect` to identify the right artboard.
2. Use `artboard.duplicate` and label the copy with `artboard.rename`. Adjust the copy and check the spacing.
3. Save the editable drawing before exporting the requested artwork.

## Words you may hear

A vector path is an outline described by points. An artboard is the area that frames a design. SVG is a format that can store vector shapes.

## Known limits

A photo placed inside vector artwork still has a fixed pixel size. Check fonts and the chosen export format before sharing.
