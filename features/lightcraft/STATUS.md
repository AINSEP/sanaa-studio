# LightCraft module

**Pinned release: 0.24.0** (2026-12-24, from 0.23.0). All three downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`, the editor passes its case in `apps/server/tests/browser/craft-editors.e2e.test.ts`, and the command audit ran all 487 commands with no engine failure. The catalog was read again: 53 commands added, none removed; nearly every command also takes an optional `interaction` number, which Studio does not send. The licenses are unchanged (MIT, Apache-2.0, OFL fonts). `NOTICE` now says the desktop app and the CLI offer a separately downloaded RawNIND model (CC BY 4.0) after its terms are accepted; Studio's sandbox gives the engine no network. Notes below that name 0.22.0 were made with that release. The macOS program has not been run at 0.24.0.

LightCraft 0.22.0 develops and exports Library images as an optional module. Its Studio page under **Develop photos** applies exposure, contrast and saturation. Each successful edit files a new PNG, JPEG or WebP with the source asset ID, operation, normalized parameters and pinned engine version. The Library applies its image privacy settings on filing.

## Installation and commands

- The Modules tab offers the pinned macOS universal release with download size, confirmation, progress, cancellation, Remove and license notices. The installer checks the committed length and SHA-256 before unpacking. Linux and Windows show that the engine is unavailable through Sanaa.
- Sanaa discovers `engines/lightcraft/0.24.0/lightcraft-cli` under its data folder. An absolute `SANAA_LIGHTCRAFT_PATH` overrides that path. A custom path grants read access to the resolved executable. An invalid override makes the engine unavailable. Discovery never looks on `PATH`.
- `light.inspect` reports oriented dimensions. `light.apply` renders typed develop controls to PNG. `light.export` renders PNG, JPEG or WebP with the requested size and quality options. `light.run_command` runs one or more ordered catalog steps and exports the staged photo. `light.list_commands` browses the pinned catalog and `light.describe_command` returns parameter documentation. `light.job.get` and `light.job.cancel` watch and stop work.
- Sources use the Library's PNG, JPEG and WebP formats. Catalog parameters use the Craft path, link, character and size checks. The exact `text` key is literal text and still goes through character validation. A refused command input stops before engine launch.

## Sandbox

- Version checks, including the one after download, and headless sessions require the shared Craft macOS Seatbelt policy. Each launch can read the managed install folder or custom executable. The engine also reads one job's staging folder for commands. The host copies the Library asset into `in/`. Edits can write to `out/` and `home/`. Inspections can write to `home/`. Version checks have no writable folder.
- This release's headless mode has no automation-root flags. Seatbelt enforces the file scope.
- The policy allows the macOS system runtime files required for launch and rendering, including frameworks, dynamic libraries and caches, fonts, color profiles, ICU, locale and time-zone data. It also allows specific device reads and parent metadata needed to resolve allowed paths. Writes outside the folders above are limited to `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. Network access and execution of other programs are denied. Craft applies time, process-tree memory and disk limits and limits active inspections to two.

## Open questions

Fake-engine tests cover direct agent calls, staging scope and typed incidents. The pinned Mac binary was left unrun. Compatibility of this profile with LightCraft's macOS renderer and GPU remains to be verified. Linux and Windows need a supported build and an OS sandbox before Sanaa can offer installation.

## Editor page

`/modules/lightcraft/editor` frames LightCraft 0.24.0's own web build, unmodified, in its embedding mode (`?host=parent`). The tools page keeps its path as **Develop photos**. Proven on a Linux build machine without a graphics card, with software WebGL.

LightCraft has no document file. It keeps its own photo library in the browser, with demo photos and a first-run Welcome dialog, and the "open document" of Studio's tools is the photo that is active there.

- **Opens** a Library PNG, JPEG, WebP or AVIF image by LightCraft's open message, which imports it. Studio waits for the import, which took up to 35 s on the build machine the first time, and selects the photo. A picture LightCraft already has is not imported again: its photo is selected, with the edits it already had.
- **AI edits** run as LightCraft commands (`window.lightcraft.command`). `light.document.revert` puts the photo's earlier develop settings back with `develop.merge`, which restores sliders, curve, crop and masks exactly and adds one History step. LightCraft's own Undo is not used: it spans the whole library, so it could take back the owner's work on another photo, or the import itself. Ratings, flags, albums and other library changes are not reverted.
- **Save to Library** files the developed picture at full size: PNG, JPEG or WebP keep their format, anything else becomes a PNG.
- **LightCraft has no Save.** Ctrl+S does nothing there. A file made with its Export dialog arrives in the Library.
- Studio warns before leaving when the photo's settings differ from what was opened or saved. LightCraft's own `dirty` message is ignored: it reports its browser storage.
- Studio's chat covers the edit panel and its switcher (318 px) below the top bar.

### Limits and faults of the build

- **Brightening still pales very strong colours, much less than before (engine 0.24.0, left as it is).** On a JPEG, PNG or TIFF, rendering process 22 and later compresses what Exposure lifts past white instead of clipping it. Pure colours, 0.23.0 → 0.24.0:

  | Colour | +0.1 | +0.5 | +1 |
  | --- | --- | --- | --- |
  | yellow (255,255,0) | 255,255,246 → 255,255,37 | 255,255,255 → 255,255,73 | 255,255,255 → 255,255,88 |
  | cyan (0,255,255) | 140,255,255 → 21,255,255 | 255,255,255 → 46,255,255 | 255,255,255 → 57,255,255 |
  | green (0,255,0) | 117,255,117 → 45,255,45 | 255,255,255 → 87,255,87 | 255,255,255 → 106,255,106 |
  | magenta (255,0,255) | 255,47,255 → 255,14,255 | 255,112,255 → 255,35,255 | 255,169,255 → 255,44,255 |
  | red (255,0,0) | 255,38,38 → 255,32,32 | 255,94,94 → 255,69,69 | 255,141,141 → 255,87,87 |

  No change and Exposure 0 leave pixels within 1 level of the source, and darkening renders as before. In three synthetic photo-like pictures, no pixel of any was flat white from the lift at +1 except what already was near white.
- **A picture already in the editor's library keeps the old rendering.** LightCraft renders each photo with the process it was saved with: photos that entered the library under 0.23.0 are on process 19, also ones never edited, and brightening them still turns strong colours pale. `develop.reset` (it drops the photo's edits) or LightCraft's Update to Current Process moves a photo to process 28. The Develop photos tools import afresh each time, so they use 28.
- **Highlights acts differently, also on photos edited under 0.23.0.** 0.24.0 makes Highlights follow the picture's own tonal range and applies that to process 19 as well, so an existing Highlights edit looks different after the update (up to 45 levels in the test picture; −60 darkened it much less). On a picture with a narrow range it is gentler than before, on one with a wide range stronger.

- In the web build, **Export** with an empty Folder field does nothing and says nothing, also in the build on its own. Typing any folder name makes it hand the file over.
- A photo's edits stay in LightCraft's library, so opening the same Library picture again shows them. `develop.reset` returns the original look.
- LightCraft's library lives in the browser; it is not part of Studio's data folder.
