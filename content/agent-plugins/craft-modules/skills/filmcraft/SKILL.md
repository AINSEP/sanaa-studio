---
name: filmcraft
description: "Cut together video clips, audio and captions on a timeline."
---

# FilmCraft

Cut together video clips, audio and captions on a timeline. Use EffectCraft for a shot with animated effects or SoundCraft to work closely on a recording.

Engine version 0.21.1. The command IDs below are engine commands. Use the module's Studio tools for discovery, inputs, execution and saving. Check the live parameter descriptions before calling a command. Start from the intended Library asset or the open document, according to the tool. If a job is queued, follow it to completion, inspect the result and tell the person where to find it.

## Main tools

Import footage, create a sequence, trim clip edges, place captions and export the finished edit.

### Cut the start off a clip

1. Identify the first moment to keep. Import the footage with `file.import` and make a sequence with `file.newSequenceFromClip` if starting from scratch.
2. Use `timeline.trim` on the clip’s in edge. Use ripple mode when later clips should close the gap. Inspect the new opening and bring the remaining clip to the start if an empty gap is left.
3. Use `file.exportMedia` to render the edit and check the opening in the exported file.

### Add readable captions

1. Create a caption track with `captions.newTrack`.
2. Place caption segments with `captions.add` at their matching speech and check their timing with `captions.list`.
3. Play the captions against the speech before export and check that the delivery format carries them.

## Words you may hear

A sequence is the editable arrangement. The playhead shows the current time. A caption track holds timed words.

## Known limits

Moving or shortening a clip can leave a gap or shift later clips, depending on the editing operation. Check the timeline and the export separately.
