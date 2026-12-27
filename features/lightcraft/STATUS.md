# LightCraft module

**Pinned release: 0.23.0** (2026-12-22, from 0.22.0). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 27 commands added, none removed. Notes below that name 0.22.0 were made with that release. The macOS program has not been run at 0.23.0.

LightCraft 0.22.0 develops and exports Library images as an optional module. Its Studio page under **Develop photos** applies exposure, contrast and saturation. Each successful edit files a new PNG, JPEG or WebP with the source asset ID, operation, normalized parameters and pinned engine version. The Library applies its image privacy settings on filing.

## Installation and commands

- The Modules tab offers the pinned macOS universal release with download size, confirmation, progress, cancellation, Remove and license notices. The installer checks the committed length and SHA-256 before unpacking. Linux and Windows show that the engine is unavailable through Sanaa.
- Sanaa discovers `engines/lightcraft/0.23.0/lightcraft-cli` under its data folder. An absolute `SANAA_LIGHTCRAFT_PATH` overrides that path. A custom path grants read access to the resolved executable. An invalid override makes the engine unavailable. Discovery never looks on `PATH`.
- `light.inspect` reports oriented dimensions. `light.apply` renders typed develop controls to PNG. `light.export` renders PNG, JPEG or WebP with the requested size and quality options. `light.run_command` runs one or more ordered catalog steps and exports the staged photo. `light.list_commands` browses the pinned catalog and `light.describe_command` returns parameter documentation. `light.job.get` and `light.job.cancel` watch and stop work.
- Sources use the Library's PNG, JPEG and WebP formats. Catalog parameters use the Craft path, link, character and size checks. The exact `text` key is literal text and still goes through character validation. A refused command input stops before engine launch.

## Sandbox

- Version checks, including the one after download, and headless sessions require the shared Craft macOS Seatbelt policy. Each launch can read the managed install folder or custom executable. The engine also reads one job's staging folder for commands. The host copies the Library asset into `in/`. Edits can write to `out/` and `home/`. Inspections can write to `home/`. Version checks have no writable folder.
- This release's headless mode has no automation-root flags. Seatbelt enforces the file scope.
- The policy allows the macOS system runtime files required for launch and rendering, including frameworks, dynamic libraries and caches, fonts, color profiles, ICU, locale and time-zone data. It also allows specific device reads and parent metadata needed to resolve allowed paths. Writes outside the folders above are limited to `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. Network access and execution of other programs are denied. Craft applies time, process-tree memory and disk limits and limits active inspections to two.

## Open questions

Fake-engine tests cover direct agent calls, staging scope and typed incidents. The pinned Mac binary was left unrun. Compatibility of this profile with LightCraft's macOS renderer and GPU remains to be verified. Linux and Windows need a supported build and an OS sandbox before Sanaa can offer installation.

## Editor page

`/modules/lightcraft/editor` frames LightCraft 0.23.0's own web build, unmodified, in its embedding mode (`?host=parent`). The tools page keeps its path as **Develop photos**. Proven on a Linux build machine without a graphics card, with software WebGL.

LightCraft has no document file. It keeps its own photo library in the browser, with demo photos and a first-run Welcome dialog, and the "open document" of Studio's tools is the photo that is active there.

- **Opens** a Library PNG, JPEG, WebP or AVIF image by LightCraft's open message, which imports it. Studio waits for the import, which took up to 35 s on the build machine the first time, and selects the photo. A picture LightCraft already has is not imported again: its photo is selected, with the edits it already had.
- **AI edits** run as LightCraft commands (`window.lightcraft.command`). `light.document.revert` puts the photo's earlier develop settings back with `develop.merge`, which restores sliders, curve, crop and masks exactly and adds one History step. LightCraft's own Undo is not used: it spans the whole library, so it could take back the owner's work on another photo, or the import itself. Ratings, flags, albums and other library changes are not reverted.
- **Save to Library** files the developed picture at full size: PNG, JPEG or WebP keep their format, anything else becomes a PNG.
- **LightCraft has no Save.** Ctrl+S does nothing there. A file made with its Export dialog arrives in the Library.
- Studio warns before leaving when the photo's settings differ from what was opened or saved. LightCraft's own `dirty` message is ignored: it reports its browser storage.
- Studio's chat covers the edit panel and its switcher (318 px) below the top bar.

### Limits and faults of the build

- **Brightening turns very strong colours pale (engine 0.23.0, left as it is).** Where exposure pushes a channel past full scale, the engine blends the pixel toward a grey of the same brightness until it fits, rather than clipping the channel: first at the tone map in its Rec.2020 working space, then at the sRGB output (`crates/pipeline/src/finish.rs`, `luminance_tone` and `gamut_map_to`; the crate's own overview lists both). At Exposure +0.1 pure yellow (255,255,0) becomes (255,255,246) and pure green (0,255,0) becomes (118,255,118). No change and Exposure 0 leave every pixel as it was. In pictures with shaded colours +0.1 is hardly visible, but at +0.5 and +1 bright petals and skies go pale or white. Studio sends only the values asked for, and the engine alone gives identical pixels. HDR editing did not change it. The Neutral profile lessens it but flattens every picture, also at Exposure 0, so Studio does not switch it on.

- In the web build, **Export** with an empty Folder field does nothing and says nothing, also in the build on its own. Typing any folder name makes it hand the file over.
- A photo's edits stay in LightCraft's library, so opening the same Library picture again shows them. `develop.reset` returns the original look.
- LightCraft's library lives in the browser; it is not part of Studio's data folder.
