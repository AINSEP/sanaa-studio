---
name: texturecraft
description: "Paint or apply surface details directly on a 3D model."
---

# TextureCraft

Paint or apply surface details directly on a 3D model. Use MaterialCraft to build a reusable material from connected steps or PhotoCraft to edit a flat picture.

Engine version 0.7.4. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use mesh projects, fill and paint layers, masks, and camera views to check coverage.

### Give a model a base finish

1. Open the model project or start with a sample mesh using `project.new`.
2. Use `layer.add.fill` for an overall color and surface finish. Try a small roughness change if the surface looks overly shiny.
3. Use `camera.orbit` to inspect both sides, then save the project through the editor or keep the job’s project output.

### Add a painted detail over the base

1. Inspect the project with `project.inspect` and identify the surface to edit.
2. Use `layer.add.paint` on a separate layer and use the painting tools to place the detail. Inspect it from more than one angle.
3. Save the editable project and check for visible seams along the edges of the detail.

## Words you may hear

A mesh is the 3D shape. A texture is a picture mapped onto it. Roughness describes how spread out a reflection looks.

## Known limits

Texture painting depends on how the mesh surface is mapped. Some interactive strokes and viewport operations need the editor.
