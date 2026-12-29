---
name: materialcraft
description: "Build reusable surface materials by connecting steps that generate or change images."
---

# MaterialCraft

Build reusable surface materials by connecting steps that generate or change images. Use TextureCraft to paint details on a specific 3D model or PhotoCraft to retouch a picture.

Engine version 0.5.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use the node library, graph editor and previews to turn inputs into surface maps.

### Start a material graph

1. Create a graph with `file.new` using a template suited to the requested material.
2. Find a relevant input or pattern with `library.list`, add it with `graph.node.add`, then use `graph.connect` with the returned node ID and the destination input. Match the data at each end, such as a color image going into a color input.
3. Use `view.2d` to inspect the output and save the editable graph using the editor or the job’s project output.

### Make an alternate material from a graph

1. Start the Studio job from the source graph or open the graph in the editor. Inspect its structure with `graph.properties`.
2. Change a named exposed control with `graph.exposed.set` if the graph provides one. Check how that changes the output.
3. Use the Studio material export tool to write the requested maps, then check their names and dimensions.

## Words you may hear

A node is one step. Connections carry results between steps. A map is an image that controls a surface property.

## Known limits

An exposed input has to exist before it can be adjusted. Exported maps require compatible channel assignments in the destination renderer.
