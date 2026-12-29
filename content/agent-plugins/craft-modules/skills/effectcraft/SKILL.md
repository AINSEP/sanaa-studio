---
name: effectcraft
description: "Build a shot with layered effects, animated graphics or titles."
---

# EffectCraft

Build a shot with layered effects, animated graphics or titles. Use FilmCraft to arrange many shots, or AniCraft for frame-by-frame drawings.

Engine version 0.27.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Create a composition, add footage and text layers, apply an effect, and animate changes over time.

### Add a title over footage

1. Create a composition with `comp.new` using the footage size and duration.
2. Import the footage with `file.import`, then pass the returned item to `layer.addItem` to place it at the start of the composition. Add a separate title layer with `layer.newText`.
3. Use `layer.transform` to position the title where it can be read. Preview against bright and dark frames before saving with `file.saveAs`.

### Try an effect on one layer

1. Inspect the composition with `comp.info` and identify the layer to change.
2. Find an effect with `effect.list` and apply it with `effect.apply` using the intended layer and supported settings.
3. Inspect the effect across the time range. Use `edit.undo` if the effect makes the shot harder to read.

## Words you may hear

A composition holds the shot. A keyframe records a value at a time. A mask controls where a layer is seen.

## Known limits

Some catalog commands need a desktop window. A saved composition is an editable project and requires rendering for video delivery.
