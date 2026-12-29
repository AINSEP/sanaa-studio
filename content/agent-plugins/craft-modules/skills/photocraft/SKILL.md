---
name: photocraft
description: "Edit the pixels in a photo or a layered image."
---

# PhotoCraft

Edit the pixels in a photo or a layered image. Use LightCraft to sort and develop a set of photos, or VectorCraft to draw a logo from shapes.

Engine version 0.24.6. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Use crop and resize for framing and delivery size. Use brightness, contrast and saturation for correcting the whole picture. Select a layer before working on one part.

### Brighten a dark photo

1. Open the intended image and inspect it with `document.inspect`.
2. Use the Studio photo adjustment tool or apply a small increase with `image.adjustments.brightnessContrast`. Check whether bright areas retain detail before increasing it again.
3. Save an editable copy if the source has layers. Export a flat image for sharing.

### Crop for a profile picture

1. Find the subject and choose a square that leaves room around the face.
2. Use `image.crop` with the measured rectangle. Crop first, then call `image.imageSize` if the destination needs a specific pixel size.
3. Check that the edges are clear and keep the original image in Library.

## Words you may hear

A pixel is one dot of the picture. A layer is a sheet in the image stack. Contrast is the difference between light and dark areas.

## Known limits

Cropping can remove picture area. Flat exports lose the layer structure, and JPEG has no transparency.
