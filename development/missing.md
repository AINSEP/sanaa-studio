# What Sanaa is missing

A parking lot of gaps, compared with what creative suites (Adobe, CapCut and others) offer. We come back to these later; `roadmap.md` holds what's actually scheduled. Stock media libraries are deliberately left out.

**Ground rules:**
- **Local only:** no paid cloud services.
- **AI generation runs on the user's machine,** so expect small, low-res models on modest hardware.
- **Outside services** are reached through agentic plugins, integrations and MCP, never hard-wired into core.

## Big gaps (nothing built or planned in detail yet)
- **Photo editing (Photoshop-style):**
  - adjustments: brightness/contrast, levels, curves, hue/saturation, white balance;
  - masks; brushes and painting; healing/clone;
  - selection tools (lasso, magic wand, select subject); filters (blur, sharpen, noise).
- **Photo develop (Lightroom-style):** RAW camera files, non-destructive develop settings, presets/looks, batch-apply to many photos.
- **Motion and effects (After Effects-style):**
  - keyframe any property;
  - motion tracking (text that follows a moving object);
  - rotoscoping (cutting a subject out of moving video);
  - compositing, blend modes.
- **Smooth playback:** real-time preview of a timeline with effects, proxy (low-res) files for big footage, hardware decoding, caching.
- **Color:** color management (ICC profiles), LUTs, color grading wheels, scopes (waveform, histogram), HDR.
- **Audio (Audition-style):** multi-track mixer, EQ/compression/effects, noise removal, music ducking under voice.
- **Local AI generation (Firefly-style),** sized for modest hardware:
  - image generation and generative fill;
  - low-res video generation where feasible;
  - text-to-speech and voice;
  - music and sound effects.
- **Content Credentials (C2PA):** a signed "how this was made" manifest embedded in exported files, built from our provenance records.

## Partly planned
- **Video timeline** (multi-track, split, speed, transitions, effects presets): basics only today (trim, join, convert).
- **Captions and silence/filler cuts:** automatic captions use on-device recognition on macOS. Silence detection is available. Filler cuts are still planned.
- **Text, titles and motion graphics:** planned (Revideo, Lottie); not built.
- **Green screen / background removal for video:** FFmpeg chroma key planned; AI cutout not.
- **Auto-reframe** (landscape to vertical): planned alongside magic resize.
- **Beat sync:** planned (librosa).
- **Templates, magic resize, richer vector tools and AI image tools:** on the roadmap.
- **Project format:** use industry standards where they exist (see roadmap) instead of inventing one.

## Infrastructure every real editor needs
- Project-wide versions and restore points beyond the Canvas document’s bounded undo and redo.
- Export presets (YouTube, TikTok, Instagram), including batch export.
- Media cache management and broader relinking beyond Canvas image layers.
- A global command palette and shortcuts beyond the Canvas editor (every shortcut maps to a tool).

## Reference: suite apps and what they're for
| App | What it is | Sanaa area |
|---|---|---|
| CapCut | Easy video editor with AI buttons, aimed at social video | Video timeline, captions, templates |
| Premiere / Final Cut / DaVinci Resolve | Professional video editors | Video timeline |
| After Effects | Motion graphics, effects, compositing | Motion |
| Photoshop / GIMP / Krita / Affinity Photo | Photo editing and painting | Photo editing |
| Lightroom / darktable / RawTherapee | Photo organizing and RAW develop | Library + develop |
| Illustrator / Inkscape / Figma | Vector and design | Canvas + vector |
| Audition / Audacity | Audio editing | Audio |
| Canva | Templates, brand kits, easy design | Templates, brand kit, resize |
| Firefly | AI generation | Local AI generation |
| Blender | 3D and animation | Out of scope |
