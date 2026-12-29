---
name: figcraft
description: "Plan screens, reusable interface pieces and shared boards."
---

# FigCraft

Plan screens, reusable interface pieces and shared boards. Use VectorCraft for standalone artwork or DeckCraft for a slide presentation.

Engine version 0.21.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use frames for screen layouts, components for repeated pieces, and stickies and connectors for board work.

### Organize a simple screen

1. Open the design document and use `frame.create` for a screen at the expected size.
2. Arrange the content in reading order. Use `component.create` for an element meant to be reused, then check it with `component.list`.
3. Inspect a whole screen and check that the main action is easy to identify.

### Make a board of ideas

1. Start in a board document and create short notes with `board.sticky`.
2. Group notes by topic on the board and use `board.connector` where one idea leads to another.
3. Use `board.label` for a relationship that needs explanation. Read the board in the direction of the arrows.

## Words you may hear

A frame groups content in an area. A component is a reusable original. A connector is a line between ideas.

## Known limits

Board commands need a board context. A screen mockup depicts an interface and may require additional prototype connections to demonstrate behavior.
