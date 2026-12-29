---
name: lightcraft
description: "Sort and develop a collection of photos."
---

# LightCraft

Sort and develop a collection of photos. Use PhotoCraft for a layered edit, detailed pixel changes or assembling pictures together.

Engine version 0.24.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use albums, ratings and filters to find photos. Use develop controls for light and color, and export copies when ready.

### Choose keepers from a shoot

1. Import the set with `library.import`.
2. Inspect the images and apply a consistent rating with `photo.rate`. Explain the rating scale then use `library.filter` to show the keepers.
3. Collect the chosen photos together and check the count.

### Correct a dark or tinted photo

1. Inspect the photo with `photo.inspect` and read its current settings with `develop.get`.
2. Use `develop.set` for a small exposure change or `develop.wb` if an unwanted color tint is the problem.
3. Compare the result with the original and use `app.export` for a shareable copy.

## Words you may hear

Develop settings describe how a photo is displayed. White balance changes the color cast. Exposure changes overall lightness.

## Known limits

Dark areas can show more noise after brightening. Exported copies bake in the chosen look.
