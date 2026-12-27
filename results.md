# LightCraft 0.23.0 → 0.24.0: does brightening still turn strong colours pale?

Branch with the change: `fix/lightcraft-0.24`, checked commit `2b5702b`. Machine: Linux x86-64 cloud container, Node 24.24.0, no graphics card (software WebGL), running as root.

## Decision: better, so Studio moves to 0.24.0

Strong colours are much better and ordinary pictures keep their highlights. At Exposure +0.1 pure yellow went from (255,255,246) to (255,255,37) and pure green from (117,255,117) to (45,255,45). They are still somewhat paler than the source. No change, Exposure 0, darkening, Contrast and Vibrance are pixel-identical between the two versions on all four test pictures.

**Read before merging:**

1. **Highlights changed, also for photos already edited.** 0.24.0 makes Highlights follow the picture's own tonal range and applies that to process 19, the one 0.23.0 saved. An existing Highlights edit therefore looks different after the update. On my narrow-range pictures −60 is much gentler than before; with near-black areas added it is stronger than before. This reads as a deliberate design (`docs/hs-range.md`), not a fault, so it did not stop the move. It does mean "edited photos keep their look" holds for Exposure, Contrast, Vibrance and saturation edits, **not** for Highlights edits.
2. **Pictures already in the editor's library keep the old pale brightening**, even ones never edited: they stay on process 19. `develop.reset` or Update to Current Process moves them to 28. New imports and the Develop photos tools use 28.

The other way to decide would be to stay on 0.23.0 until the makers gate the Highlights change behind a process number. That is yours to choose; nothing is merged.

## What was run

Both Linux CLIs directly, same inputs and commands: `run --import <picture> [develop.set control=… value=…] develop.get app.export path=… longEdge=0`. Pictures are synthetic and made for this check: colour bars with a grey ramp, flowers, a market stall, a lagoon. New imports were on process 19 in 0.23.0 and process 28 in 0.24.0.

### Colour bars (one pixel per bar), 0.23.0 → 0.24.0

| Bar | no change | 0 | +0.1 | +0.5 | +1 | -0.5 |
| --- | --- | --- | --- | --- | --- | --- |
| yellow | 255,255,0 | 255,255,0 | 255,255,246 → **255,255,37** | 255,255,255 → **255,255,73** | 255,255,255 → **255,255,88** | 218,218,0 |
| cyan | 0,255,255 | 0,255,255 | 140,255,255 → **21,255,255** | 255,255,255 → **46,255,255** | 255,255,255 → **57,255,255** | 0,218,218 |
| green | 0,255,0 | 0,255,0 | 117,255,117 → **45,255,45** | 255,255,255 → **87,255,87** | 255,255,255 → **106,255,106** | 0,218,0 |
| magenta | 255,0,255 | 255,0,255 | 255,47,255 → **255,14,255** | 255,112,255 → **255,35,255** | 255,169,255 → **255,44,255** | 218,0,218 |
| red | 255,0,0 | 255,0,0 | 255,38,38 → **255,32,32** | 255,94,94 → **255,69,69** | 255,141,141 → **255,87,87** | 218,0,0 |
| blue | 0,0,255 | 0,0,255 | 16,16,255 → **3,3,255** | 50,50,255 → **12,12,255** | 78,78,255 → **17,17,255** | 0,0,218 |
| white | 255,255,255 | 255,255,255 | 255,255,255 | 255,255,255 | 255,255,255 | 218,218,218 |
| black | 0,0,0 | 0,0,0 | 0,0,0 | 0,0,0 | 0,0,0 | 0,0,0 |
| grey ramp 64 | 63 | 63 | 65 | 74 | 88 | 52 |
| grey ramp 128 | 127 | 127 | 131 | 148 | 174 | 108 |
| grey ramp 191 | 191 | 191 | 197 → **196** | 222 → **215** | 255 → **230** | 163 |
| grey ramp 234 | 233 | 233 | 240 → **235** | 255 → **242** | 255 → **247** | 199 |

### Photo-like pictures, 0.23.0 → 0.24.0

"Strong colours" are the source pixels with saturation above 0.75 (41 to 53 % of each picture). Saturation is (max − min) / max; hue shift is against the source, in degrees; "white" is the share of all pixels with every channel at 250 or more; "differs" is the largest and mean channel difference between the two versions.

| Picture | Edit | Saturation | Hue shift | White % | Mean luma | Differs (max / mean) |
| --- | --- | --- | --- | --- | --- | --- |
| flowers | no change | 0.901 → 0.901 | 0.0 → 0.0 | 0.00 → 0.00 | 106.1 → 106.1 | 0 / 0.00 |
| flowers | Exposure 0 | 0.901 → 0.901 | 0.0 → 0.0 | 0.00 → 0.00 | 106.1 → 106.1 | 0 / 0.00 |
| flowers | Exposure +0.1 | 0.867 → 0.886 | 0.5 → 0.3 | 0.00 → 0.00 | 109.9 → 109.5 | 231 / 1.02 |
| flowers | Exposure +0.5 | 0.750 → 0.837 | 4.1 → 1.1 | 2.29 → 0.00 | 126.9 → 123.6 | 255 / 5.10 |
| flowers | Exposure +1 | 0.591 → 0.763 | 9.1 → 2.2 | 5.84 → 0.00 | 151.7 → 142.4 | 255 / 10.99 |
| flowers | Exposure -0.5 | 0.908 → 0.908 | 0.2 → 0.2 | 0.00 → 0.00 | 90.0 → 90.0 | 0 / 0.00 |
| flowers | Highlights -60 | 0.903 → 0.901 | 0.1 → 0.1 | 0.00 → 0.00 | 98.3 → 105.1 | 53 / 5.46 |
| flowers | Contrast +30 | 0.877 → 0.877 | 0.4 → 0.4 | 0.00 → 0.00 | 106.3 → 106.3 | 0 / 0.00 |
| flowers | Vibrance +30 | 0.915 → 0.915 | 0.3 → 0.3 | 0.00 → 0.00 | 105.6 → 105.6 | 0 / 0.00 |
| market | no change | 0.907 → 0.907 | 0.0 → 0.0 | 0.00 → 0.00 | 118.9 → 118.9 | 0 / 0.00 |
| market | Exposure 0 | 0.907 → 0.907 | 0.0 → 0.0 | 0.00 → 0.00 | 118.9 → 118.9 | 0 / 0.00 |
| market | Exposure +0.1 | 0.903 → 0.905 | 0.1 → 0.1 | 1.32 → 0.00 | 122.8 → 122.2 | 96 / 0.77 |
| market | Exposure +0.5 | 0.861 → 0.894 | 0.8 → 0.2 | 8.81 → 0.00 | 138.5 → 134.9 | 225 / 4.77 |
| market | Exposure +1 | 0.734 → 0.851 | 4.3 → 0.6 | 19.36 → 0.00 | 160.0 → 151.5 | 255 / 11.14 |
| market | Exposure -0.5 | 0.916 → 0.916 | 0.2 → 0.2 | 0.00 → 0.00 | 101.1 → 101.1 | 0 / 0.00 |
| market | Highlights -60 | 0.909 → 0.908 | 0.1 → 0.1 | 0.00 → 0.00 | 104.5 → 114.5 | 45 / 9.27 |
| market | Contrast +30 | 0.907 → 0.907 | 0.1 → 0.1 | 0.00 → 0.00 | 119.6 → 119.6 | 0 / 0.00 |
| market | Vibrance +30 | 0.936 → 0.936 | 0.5 → 0.5 | 0.00 → 0.00 | 118.2 → 118.2 | 0 / 0.00 |
| lagoon | no change | 0.935 → 0.935 | 0.0 → 0.0 | 0.64 → 0.64 | 167.1 → 167.1 | 0 / 0.00 |
| lagoon | Exposure 0 | 0.935 → 0.935 | 0.0 → 0.0 | 0.64 → 0.64 | 167.1 → 167.1 | 0 / 0.00 |
| lagoon | Exposure +0.1 | 0.929 → 0.932 | 0.1 → 0.1 | 5.75 → 1.77 | 172.3 → 170.1 | 124 / 2.47 |
| lagoon | Exposure +0.5 | 0.887 → 0.923 | 0.7 → 0.2 | 15.61 → 4.62 | 193.3 → 179.7 | 235 / 14.61 |
| lagoon | Exposure +1 | 0.671 → 0.910 | 20.1 → 0.2 | 45.16 → 5.25 | 217.6 → 187.8 | 255 / 32.94 |
| lagoon | Exposure -0.5 | 0.942 → 0.942 | 0.1 → 0.1 | 0.00 → 0.00 | 142.8 → 142.8 | 0 / 0.00 |
| lagoon | Highlights -60 | 0.942 → 0.935 | 0.1 → 0.1 | 0.00 → 0.00 | 135.5 → 163.0 | 58 / 26.67 |
| lagoon | Contrast +30 | 0.930 → 0.930 | 0.1 → 0.1 | 2.87 → 2.87 | 170.6 → 170.6 | 0 / 0.00 |
| lagoon | Vibrance +30 | 0.975 → 0.975 | 0.2 → 0.2 | 0.54 → 0.54 | 166.3 → 166.3 | 0 / 0.00 |

### Highlights, in more detail (mean luma of a patch, source → result)

`wide` is the lagoon picture with near-black areas added.

| Highlights | Version | Picture | cloud 165 | sand 202 | sky 150 |
| --- | --- | --- | --- | --- | --- |
| -60 | 0.23.0 | lagoon and wide | 141 | 156 | 128 |
| -60 | 0.24.0 | lagoon | 162 | 196 | 147 |
| -60 | 0.24.0 | wide | 120 | 139 | 109 |
| +60 | 0.23.0 | lagoon and wide | 195 | 251 / 250 | 177 |
| +60 | 0.24.0 | lagoon | 168 | 208 | 152 |
| +60 | 0.24.0 | wide | 228 | 255 | 209 |

Asking 0.24.0 for process 19, 22, 23, 26 or 28 gave the same Highlights result each time, so no process number brings the old one back.

### Why exposure improved

Process 22 (`finish::expose`, storytold/lightcraft) compresses what Exposure lifts past white along a shoulder, keeping hue, on JPEG, PNG and TIFF. 0.23.0 clipped there and then blended towards grey.

## Downloads and licenses

All from the official storytold/lightcraft release v0.24.0. sha256 of each file matches the release's `SHA256SUMS.txt`. GitHub's per-asset digests and the signatures could **not** be compared (the release API is outside this session's access; signatures were not verified).

| File | Size | Unpacked | Root folder | sha256 |
| --- | --- | --- | --- | --- |
| lightcraft-cli-0.24.0-macos-universal.zip | 177,166,072 | 462,638,763 | lightcraft-cli-0.24.0-macos-universal | 86146f61052007796b433d8e8e06a5de44379bbfa70c9699af7afe283fcfad53 |
| lightcraft-0.24.0-linux-x86_64.tar.gz | 174,132,499 | 384,520,905 | lightcraft-0.24.0-linux-x86_64 | d350154b80d9f28b03f3f7df3d3d252c425a5934005fcee23aed6d1609739f87 |
| lightcraft-web-0.24.0.zip | 102,097,820 | 144,955,030 | lightcraft-web-0.24.0 | 5aba29711eba34e103ff8d3f86ed3a41538b525bfc135b3bc208e57f0319a57c |

LICENSE-MIT, LICENSE-APACHE and every OFL font license are byte-identical to 0.23.0. NOTICE changed one paragraph: the desktop app and the CLI now offer a separately downloaded RawNIND model by default, used under CC BY 4.0 after its terms are accepted (before: an optional build feature under GPL-3.0). Studio's copy of NOTICE is updated; its sandbox gives the engine no network.

## Catalog

434 → 487 commands. 53 added, none removed. 432 of the older ones now also take an optional `interaction` number. 82 differ beyond that. Those Studio uses or tests: `album.create` (+`ids`), `album.createSmart` (more filter fields), `app.export` (+`filmCameraAsExif`, watermark `photoTags`, off by default), `catalog.query`, `crop.set` (+`suggestionFor`), `develop.get`, `develop.wbPick` (+`size`), `library.filter`, `library.groups`, `library.import`, `library.importPreview`, `library.memory`, `mask.add`, `photo.allMetadata`, `photo.inspect`, `photo.setMeta`, `profiles.list`, `spot.add`. All additions; no parameter Studio sends was removed or renamed. Added commands: see the end of this file.

The repo's catalog generator could not run (also on `origin/main`): its job folder was outside the sandbox's work folder, and it passed LightCraft folder flags it does not take. Fixed in its own commit; it then reproduced the committed 0.23.0 catalog byte for byte. The pinned counts in the audit (434 → 487, total 7,927 → 7,980) moved with it.

## Editor page

- `craft-editors.e2e.test.ts` with `SANAA_EDITORS=lightcraft`: exit 0, 1 pass, 6 skipped (other editors' cases). It covers install, draw, light and dark, open, edit, save.
- `craft-modules.e2e.test.ts`, the LightCraft case: exit 0, 1 of 1.
- Looked at by eye: the edit panel is where it was (318 px, below a 42 px top bar), light and dark follow Studio, `host=parent` import works, and LightCraft's own Export dialog delivers into the Library once a folder name is typed. With an empty folder it still does nothing, as recorded before.
- Studio reads no saved appearance for LightCraft (no startup theme); it sends `view.appearance`, which is unchanged.

## Photos edited under 0.23.0

One real browser profile and one Studio data folder, on the same address: edited on `origin/main` (0.23.0), reopened on the branch (0.24.0). Library photo count stayed 28, and every develop setting and the process number (19) were unchanged.

| Edit made in 0.23.0 | Picture after the update |
| --- | --- |
| Exposure +0.1 | identical |
| Exposure +0.5, Saturation +10 | identical |
| Contrast +30, Vibrance +30 | identical |
| Highlights -60 | **differs**: max 45 levels, mean 9.3 |

A picture 0.23.0 had imported and not edited: still process 19 in 0.24.0; +0.5 there turns yellow and green bars white. After `develop.reset`, +0.5 gives (255,255,73) and (87,255,87).

## Command audit (local, LightCraft only)

`run.mjs run --engine lightcraft` on `2b5702b`: exit 0. 487 of 487 rows, no engine failure, no failed or unavailable command, 3 of 3 controls refused as they should, no catalog difference. 139 generated inputs were refused (counted apart, not a failure). Studio comparisons: 17 of 18 confirmed (15 required).

The one `wrong` row is `photo.inspect`: the two replies differ only in `captured`, which is the file time of two separate copies, one second apart. It was `wrong` in both full runs; run alone four times it was confirmed twice and wrong twice. 0.23.0 fills `captured` the same way and was confirmed on the one run there, so this is a timing flake in the comparison, not an engine change. (A single-command run exits 1 for lack of the other comparisons.) Left as it is. No `.unavailable.json` is needed.

## Not tested

- The macOS program (no Mac).
- Raw files, and HDR output.
- Real photographs; the pictures are synthetic.
- A Studio data folder from a real installation; the upgrade test used a fresh one.
- A real graphics card.
- A real AI chat using the LightCraft tools (the craft-e2e cases 03 and 17).

## For the makers (not posted anywhere)

LightCraft 0.24.0 changes how Highlights renders under process numbers that 0.23.0 had already released (18 and 19): edit a JPEG with Highlights −60 in 0.23.0, open the same library in 0.24.0, and the picture differs.

## Pictures

In `pictures/`: `<picture>-exposure.jpg` and `<picture>-edits.jpg` (source, 0.23.0, 0.24.0), `edited-before-and-after-update.jpg`, `editor-light-dark.jpg`.
## Every check on `2b5702b`

Node 24.24.0, pnpm 10.33.2, `CI=true`, every step run even after a failure.

| Check | Exit | Counts |
| --- | --- | --- |
| gates: pnpm install --frozen-lockfile | 0 |  |
| gates: apt-get install ffmpeg | 0 |  |
| gates: pnpm build | 0 |  |
| gates: jini-host-checks ci-workflow | 0 |  |
| gates: lint:ox | 0 |  |
| gates: lint:hooks | 0 | 43 warnings, 0 new |
| gates: lint:es | 0 | 0 errors, 2 file-length warnings in files not changed here |
| gates: boundaries | 0 |  |
| gates: typecheck:node | 0 |  |
| gates: typecheck:dom | 0 |  |
| gates: parity | 0 | 126 operations, 241 marked controls |
| gates: i18n-check | 0 | 816 labels |
| gates: test | **1** | 1647 tests: 1643 pass, 2 fail, 2 skipped |
| gates: metrics | 0 |  |
| gates: emit:node | 0 |  |
| gates: emit:dom | 0 |  |
| craft-linux: pnpm install | 0 |  |
| craft-linux: Bubblewrap | 0 |  |
| craft-linux: launcher and adversary | 0 |  |
| craft-linux: sandbox tests | 0 | 20 of 20 |
| shell-browser: pnpm install | 0 |  |
| shell-browser: pnpm build | 0 |  |
| shell-browser: test:shell-browser | **1** | 5 tests: 0 pass, 5 fail (4 layouts and their parent) |
| shell-browser: test:shell-sweep | 0 | 1 of 1 |
| shell-browser: playwright-core install --with-deps chromium | not run | the browser was already installed on this machine, which forbids reinstalling it |

Left out as needing GitHub: artifact uploads, the pull request body check and `renew:shell-pictures`.

**Failures, the same on `origin/main` (53f95ba) here, and left alone** (main: 1647 tests, 1643 pass, 2 fail, 2 skipped):

- `apps/server/tests/chat-opencode.test.ts`, "opencode with Full CLI access off refuses to run even when signed in to SubQ": got `signed-in`, expected `signed-out`.
- `packages/chat-agent/tests/cli-failure.test.ts`, "Codex usage limits in structured errors preserve the reset time": the `3` of the time was redacted as a secret.
- `test:shell-browser`: the menu row picture differs by 4.40% (light 1440), 7.15% (light 900), 4.34% (dark 1440) and 7.07% (dark 900), on both.

**One failure was caused by this change and is repaired** (commit `2b5702b`): `staged-craft.test.ts`, "light preserves typed 422 and 503 failures", expected the whole `photo.inspect` parameter text in a refused step. 0.24.0's text is longer than a failure may be (`failureChars`), so the product cuts it, as designed. The test now expects exactly that cut.

An earlier run of all checks used the machine's default Node 22 by mistake; it also failed `open-browser.test.ts` ("a browser opener that keeps running…"), on the branch and on main alike. It passes on Node 24. The upgrade test and the editor screenshots above ran Studio on Node 22.

## Added commands (53; removed: 0)

- `album.duplicate` — Duplicate Album
- `album.moveEarlier` — Move Earlier in Album
- `album.moveLater` — Move Later in Album
- `album.orderPhotos` — Move in Custom Order
- `album.setPhotoOrder` — Set Custom Order
- `crop.applySuggestion` — Apply Crop Suggestion
- `crop.aspects` — Crop Aspect Ratios
- `crop.builtinAspect.hide` — Hide Crop Aspect Ratio
- `crop.customAspect.delete` — Delete Crop Aspect Ratio
- `crop.customAspect.move` — Move Crop Aspect Ratio
- `crop.customAspect.save` — Save Crop Aspect Ratio
- `crop.suggest` — Suggest Crops
- `crop.toFilmFrame` — Crop to Frame
- `develop.autoFix` — Auto Fix
- `develop.infrared` — Infrared camera look
- `develop.negative` — Convert Negative
- `develop.negativePick` — Film Base Selector
- `develop.negativeRoll` — Measure Selection as a Roll
- `develop.wbSample` — White Balance Sample
- `folder.metadataPump` — Save or Read Folder Metadata in the Background
- `folder.readMetadata` — Read Metadata from Files
- `folder.saveMetadata` — Save Metadata to Files
- `geometry.constrainCrop` — Constrain Crop
- `geometry.upright.auto` — Perspective Correction — Auto
- `geometry.upright.full` — Perspective Correction — Full
- `geometry.upright.level` — Perspective Correction — Level
- `geometry.upright.off` — Perspective Correction — Off
- `geometry.upright.vertical` — Perspective Correction — Vertical
- `library.dateHistogram` — Capture Date Timeline
- `library.findMissingOnOtherDrives` — Find Missing Photos on Other Drives
- `library.lastFailedTrashCommit` — Erased Files After a Failed Trash Commit
- `library.retryTrashRestores` — Retry Restoring Files from Trash
- `map.folder.add` — New Location Folder
- `map.folder.photos` — Photos in Location Folder
- `map.folder.remove` — Delete Location Folder
- `map.folder.update` — Edit Location Folder
- `map.locations.confirm` — Keep Saved Locations List
- `map.search` — Search the Map
- `metadata.applyLocations` — Save Filled Locations
- `metadata.fillLocations` — Fill Locations in Current View
- `metadata.pumpLocations` — Advance Location Filling
- `photo.fujiRecipe` — Fujifilm Recipe
- `photo.labHistogram` — Lab Histogram
- `photo.trashFiles` — Move Files to Trash
- `preset.createGroup` — New Preset Group
- `preset.deleteGroup` — Delete Preset Group
- `preset.favoriteGroup` — Favorite Preset Group
- `preset.renameGroup` — Rename Preset Group
- `profile.deleteGroup` — Delete Imported Profile Group
- `profile.moveImported` — Move Imported Profile to Group
- `profile.renameGroup` — Rename Imported Profile Group
- `profile.renameImported` — Rename Imported Profile
- `spot.findFilmDefects` — Find Film Defects
