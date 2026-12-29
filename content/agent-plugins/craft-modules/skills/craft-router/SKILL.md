---
name: craft-router
description: Choose one Craft module for an editing request phrased in everyday words.
---

# Route an editing request

1. Figure out what the person wants to change and what they want to end up with. Use the current selection, open document and attached files to resolve words such as “this.”
2. Match the job to a module using the table. Use the kind of edit as well as the file type. A portrait touch-up and a batch of photos from one shoot call for different tools.
3. If the choice is unclear, ask one concrete question in ordinary words. For “make this look better,” where a photo and a video are both selected, ask “Do you mean the photo or the video?” Wait for the answer before loading a module.
4. Call `load_agent_plugin` with id `sanaa/craft-modules` and the skill name from the table. Load only that skill for this edit. If the person asks for several kinds of work, route the current step, then route each subsequent step when needed.
5. Use the selected module's Studio tools. Tell the person what changed and where to find the result. For workspace questions such as finding a file or understanding saving, load `sanaa/sanaa-studio`.

| When the job is about | Example request | Skill |
| --- | --- | --- |
| Pixel edits to a single image | Make this photo brighter | photocraft |
| Timing or arrangement of video clips | Cut the start off this video | filmcraft |
| Trimming, mixing or leveling a recording | Raise the volume of this voice recording | soundcraft |
| Compositing or animating a shot | Make this title move over the footage | effectcraft |
| Drawing scalable logos or icons | Draw a logo that stays sharp at any size | vectorcraft |
| Sorting or developing a collection of photos | Rate the photos from this shoot | lightcraft |
| Laying out printed or paginated material | Lay out this two-page brochure | designcraft |
| Planning interfaces or laying out a board | Make a mockup of this sign-in screen | figcraft |
| Arranging a presentation | Move the closing slide to the end | deckcraft |
| Editing the pages of an existing PDF | Turn the third page of this PDF upright | pdfcraft |
| Painting on a particular 3D object | Paint a stripe on this 3D model | texturecraft |
| Creating a reusable surface from connected nodes | Build a reusable brushed metal material | materialcraft |
| Moving drawn objects or characters over frames | Animate this drawn character frame by frame | anicraft |
