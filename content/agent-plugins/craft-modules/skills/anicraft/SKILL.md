---
name: anicraft
description: "Draw characters or shapes and make them move over time."
---

# AniCraft

Draw characters or shapes and make them move over time. Use EffectCraft for a title or a shot over footage, or FilmCraft to edit rendered scenes together.

Engine version 0.3.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use the stage, layers, symbols and timeline to draw and animate motion.

### Draw a simple scene

1. Create a document with `file.new` and set the stage size with `doc.set_stage`.
2. Use `layer.new` to separate a foreground object from its background. Draw a starter shape with `draw.ellipse` or `draw.rect`.
3. Inspect a frame with `file.export_png` and keep an editable copy with `file.save_as`.

### Move a drawn object across the stage

1. Put the object on its own layer at the opening frame. Extend the span to the planned final frame with `timeline.insert_frame`, then use `timeline.create_motion_tween` at the opening frame.
2. Go to the final frame with `timeline.goto`. Select the object with `element.select` and move it with `element.translate`. The tween fills in the motion between the opening and final positions.
3. Use `timeline.goto` to check a middle frame and the final pose before saving.

## Words you may hear

The stage is the visible area. A keyframe stores a pose at a particular frame. A tween fills in the motion between poses.

## Known limits

Different tween modes expect different kinds of objects and layers. A PNG shows one frame and cannot play motion.
