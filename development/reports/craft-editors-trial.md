# Every Craft editor in Studio

Tried on 2026-12-22 on a Linux cloud machine without a graphics card (Chromium, software WebGL), first each browser build on its own, then the same thing inside Studio. Every download was checked against the SHA-256 its release publishes. Nothing in a build was changed. Screenshots of both are on the branch `trial/craft-editor-screenshots` as `<module>-alone.jpg` and `<module>-studio.jpg`.

All twelve modules with a browser build open as an editor page at `/modules/<name>/editor`. AniCraft has none, neither in 0.3.0 nor in 0.4.0, which is out now; its page is as it was.

| Module | Version | Starts alone | Works in Studio | Open and save | AI tools | Verdict |
|---|---|---|---|---|---|---|
| FilmCraft | 0.21.1 | yes | yes, chat beside | video, sound, pictures and projects open; saves a project; its own Save and exports reach the Library | on the open project | works; narrow windows are tight |
| EffectCraft | 0.27.0 | yes | yes, chat over its right column | as FilmCraft; its own Save downloads a file | on the open project | works; saved projects need their footage relinked (ArtCraft) |
| VectorCraft | 0.27.0 | yes | yes, chat over its right column | SVG, PDF, pictures, projects; its own Save and exports reach the Library | on the open drawing | works |
| DeckCraft | 0.20.0 | yes | yes, chat beside | PowerPoint and DeckCraft files; a PNG or JPEG goes onto the slide; its own Save and exports reach the Library | on the open deck | works |
| LightCraft | 0.23.0 | yes | yes, chat over its right column | opens pictures, saves the developed picture; its exports reach the Library | on the active photo | works; it is a photo library, not a document editor |
| SoundCraft | 0.21.0 | yes | yes, chat beside | sound, the sound of a video, sessions; saves one file with the sound in it; its own Save downloads a file | on the open session | works; listening was not possible here |
| DesignCraft | 0.23.0 | yes | yes, chat over its right column | DesignCraft and IDML; its own Save downloads a file | on a copy, then swapped in | works |
| FigCraft | 0.21.0 | yes | yes, chat beside | FigCraft, SVG and PNG tried; saves a FigCraft file; its own Save and exports reach the Library | on the open design | works |
| MaterialCraft | 0.5.0 | yes | yes, chat beside | its packages; `.sbs` is converted first; its own Save does not reach the Library | on a copy, opened beside the old one | works; earlier copies stay listed in it |
| TextureCraft | 0.7.4 | yes | yes, chat beside | its projects; its own Save downloads a file | on a copy, then swapped in | works |
| PhotoCraft | 0.24.6 | only with a folder moved (ArtCraft) | yes, chat over its right column | pictures and PSD; saves a PSD; its own Save downloads a file | on a copy, then swapped in | works |
| PdfCraft | 0.23.2 | yes | yes, chat beside | PDF; its own Save and exports reach the Library | on a copy, then swapped in | works |
| AniCraft | 0.3.0 | no browser build | page unchanged | | | nothing to host |

"On the open …" means the AI's commands run in the editor itself, so your own edits and the editor's Undo stay. "On a copy" means the command-line engine changes a copy, which then replaces the open one; the editor's Undo starts over, and the module's revert tool takes the change back.

The browser build and the engine are the same version everywhere. PhotoCraft, EffectCraft, VectorCraft, LightCraft, DesignCraft, FigCraft and TextureCraft moved to a newer engine for that; the new engines add commands and remove none. **Someone who has one of these installed has to download it again from Modules after the update.**

## One job across modules

- A generated video → a still (`video.poster`) → **Open in PhotoCraft** from the Library → inverted by the AI tool → **Save to Library**. All 230,400 pixels differ from the still, and the saved picture records the still, which records the video.
- A drawing changed and saved in VectorCraft → PNG (`vector.export`) → **Open from Library** in DeckCraft, onto a slide → saved. The presentation records the picture, and the picture the drawing.
- There is no direct way from one editor to another. The owner saves to the Library, goes to the other editor and picks the file under **Open from Library** (or uses **Open in …** in the Library).
- PhotoCraft saves a layered PSD, which has no preview in the Library, and neither `photo.export` nor the other editors take it. For a slide or a film the owner exports a PNG in PhotoCraft, which downloads, and imports that by hand.

## Our faults, fixed

- Files an editor exports were mistaken for a save of the open document, or dropped (this also affected PdfCraft). They now go to the Library, or download when the Library does not take the format.
- Opening a project from the Library could replace unsaved work in editors that hold one project. Studio now says so instead.
- A project made by a module's own job, such as `texture.generate`, was not recognised as that module's project and could not be opened in its editor.
- VectorCraft's Linux engine (621 MB unpacked) was over the installer's limit, so it could not be installed.
- Taking back an AI edit could have undone steps in another document after the edit switched tabs. It now refuses.
- A first click in an editor that reports no changes counted as unsaved work.
- Fonts and icons of the builds were sent without their type.
- DeckCraft was offered SVG pictures it cannot draw (added and removed in this work).
- Two tests that count a module's download did not include its editor files.

Each has a test, except the last two points: the SVG one was seen only on the slide, and the other is a test itself.

## ArtCraft's faults, left alone

- **PhotoCraft:** the page asks for `app/snippets/…`, but the zip has that folder one level up, so it stays on "Loading PhotoCraft…". Serve the zip as it is and open it. (Studio already had a path rule for this.) It also asks for `fonts/manifest.txt`, which is not in the zip.
- **EffectCraft:** import a video, make a composition, Save As, close the project, add the saved file. The footage shows as missing ("the path is not valid") although it is there. File > Dependencies > Relink mends it.
- **EffectCraft:** two different files with the same name overwrite each other.
- **EffectCraft, FilmCraft:** opening a project over unsaved work replaces it without asking.
- **FilmCraft:** in a window about 620 px wide, its Discord button covers its File and Edit menus. In Studio this happens at 1024 px with the chat open; closing the chat brings the menus back.
- **VectorCraft:** open an SVG, press Ctrl+S, then Enter. After that its `document.save` command fails with "no file system here". Ctrl+S keeps working.
- **LightCraft:** share icon, "Export 1 Photo" with the Folder field empty: nothing happens and nothing is said. With any folder name it works.
- **DeckCraft:** inserting an SVG picture gives no error and shows an empty crossed box.
- **MaterialCraft:** opening a changed file while a package of the same name is open shows the old one.
- **DesignCraft, MaterialCraft:** make a change and reload the page: no warning, and the work is gone. In Studio, Studio warns.
- **TextureCraft:** its Unsaved Changes question cannot be answered with "Don't save" from the keyboard (paint, then Ctrl+F4).

## Known limits in Studio

- EffectCraft, SoundCraft, DesignCraft, MaterialCraft, TextureCraft and PhotoCraft have no embedding mode. Their own Save and exports do not reach the Library; **Save to Library** does. MaterialCraft's own Save opens the system's save window in Chrome.
- DesignCraft and MaterialCraft do not report changes, so Studio may warn before leaving although only a click was made.
- FilmCraft finds footage by file name. Two files with one name in the same tab can be mixed up. A second untitled project in one session is recorded with the first one's sources.
- TextureCraft names a save after the project inside the file. If the owner opens another project with the same inner name by hand, Studio records the wrong source.
- LightCraft keeps its own photo library in the browser. A picture opened again shows its earlier edits, and before anything is opened the AI tools act on one of its demo photos.
- At 1024 px with the chat open, MaterialCraft and TextureCraft are very tight.

## For a real computer

- Drawing with a graphics card (WebGPU), and speed with large files. Everything here was drawn by the processor.
- Hearing sound from FilmCraft, EffectCraft and SoundCraft.
- macOS: Cmd shortcuts, the seven new engines (only the Linux ones were run), and Windows.
- The desktop app, which serves pages from its own address.

## Not tested

- A real AI model using the tools: they were called directly.
- Figma, Penpot and JSON files in FigCraft; AVIF in LightCraft; most sound and video formats besides WAV and MP4 inside Studio.
- VectorCraft's plug-ins, PdfCraft's text recognition, and printing.
- The nightly workflow itself on GitHub. The same suite ran on this machine.

## Other checks

- 1440x900 and 1024x768 with the chat open; both sizes with it closed for PhotoCraft and PdfCraft, and 1440 for most others.
- Switching to another module and to the Library and back keeps the open document. Keys typed in an editor reach it. A failed and a cancelled download each give a clear message and a working retry.
- FilmCraft and EffectCraft open at once: Studio drew 56 frames a second, switching took 0.2 s, and typing in the chat was not held up.
- No editor needed a wider content policy.
