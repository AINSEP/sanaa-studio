---
name: soundcraft
description: "Edit recordings and balance several sound tracks."
---

# SoundCraft

Edit recordings and balance several sound tracks. Use FilmCraft if the edit must stay aligned to cuts and captions in a video.

Engine version 0.21.0. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Import audio, inspect clips, trim unwanted time, set clip gain and export the mix.

### Clean the start of a recording

1. Import with `file.import_audio` and find the clip with `clip.inspect`. Identify where the useful sound starts.
2. Use `edit.trim_clip` on the intended clip. Listen at the new boundary and use `edit.fades_create` if the cut clicks and the selected range supports a fade.
3. Export the result with `file.bounce_mix`. Check the first few seconds of the output.

### Raise a quiet clip in a mix

1. Inspect the clip and listen against the other tracks.
2. Use `clip.gain` for a small level increase. Check the loudest section for distortion before increasing it again.
3. Bounce a new mix and compare the two versions at a comfortable playback level.

## Words you may hear

Gain changes level. A fade changes it gradually. Bouncing combines the tracks into a new audio file.

## Known limits

Raising gain raises background noise too. A distorted original cannot be restored simply by turning it down.
