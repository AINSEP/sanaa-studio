# EffectCraft module

**Pinned release: 0.27.0** (2026-12-22, from 0.26.0). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 4 commands added, none removed. Notes below that name 0.26.0 were made with that release. The macOS program has not been run at 0.27.0.

EffectCraft applies visual effects to Library videos and renders a new Library video. The Studio page lets the owner apply an effect by name or ID, choose an export format, follow the edit and download the result. Agents can look up effects with `effect.list`, search the pinned command catalog with `effect.list_commands` and `effect.describe_command`, and use `effect.apply`, `effect.export` and `effect.run_command`. Agents can edit and cancel jobs directly.

## Engine and installation

- Sanaa uses the [unmodified EffectCraft 0.26.0 release](https://github.com/storytold/effectcraft/releases/tag/v0.26.0). Modules offers the verified universal ZIP on macOS arm64 and x64, with its download size, confirmation, progress, Cancel, Remove, and MIT, Apache-2.0 and third-party notices. Linux and Windows show unavailable.
- Sanaa looks in `<data>/engines/effectcraft/0.27.0/effectcraft-cli` or at the absolute path in `SANAA_EFFECTCRAFT_PATH`. A bad override prevents fallback. The version check requires `effectcraft-cli 0.26.0` and the MCP handshake requires `effectcraft` at that version.
- An edit copies a Library MP4, MOV or WebM into staging, imports it as a composition, runs the steps and renders through the queue. A typed effect targets the first footage layer by default. H.264, HEVC and AV1 file as MP4, ProRes as MOV, and WebM as WebM. Sanaa checks the output format and Library size limit, then files a new video with its source ID, operation, normalized parameters, and engine ID and version.

## Sandbox

- Both the installer and adapter use the shared `staging-only` policy. With a managed install, file reads cover the resolved engine install folder and one job's staging folder. With an override, the profile grants the executable itself and that job's staging folder. The version check has no job directory. The profile also permits the shared macOS runtime paths for frameworks, dyld, fonts, color profiles, ICU, locales, time zones and standard devices, plus parent-directory metadata. The original Library file stays outside the sandbox.
- Edits write to staging's `out/` and `home/`. Read-only sessions write only to `home/`, and version checks have no writable folder. Staging's `in/` is read-only to the engine. Network access and launching other programs are denied.
- Every launch uses the shared macOS sandbox, memory watch, disk budget and timeout. An unavailable sandbox prevents activation. Sessions have a 180-second limit and MCP requests have a 60-second limit. Cancellation stops the process group before job staging is removed.
- The shared Craft input checks cover size, depth, hidden characters, numbers and path-like strings before engine launch. Only the documented `text` key accepts literal layer copy. The host chooses file paths, and the engine's automation roots also constrain its file commands.

## Verification and open questions

Fake executable tests cover direct agent calls, rejected paths, sandbox scope, missing programs and sandboxes, version mismatch, render settings, publication and typed 503 and 422 failures. The pinned engine was left unrun. macOS qualification still needs to cover real video decoding and rendering under the profile and budgets. Project round-tripping and staging additional Library files for catalog commands remain open.

## Editor page

`/modules/effectcraft/editor` frames EffectCraft's own 0.27.0 web build, unchanged, with `?empty&nosw`: no demo project and no service worker. The worker cannot install under Studio (it first caches `./`, which the editor route does not serve), and Studio serves the files itself anyway. The chat lies over the build's Preview, Properties and Align column (305 px, below the menu and toolbar). The tools page keeps its path as "Effect tools".

- **Open:** a Library video, sound or picture is imported into the open project. A saved EffectCraft project replaces the open one; its footage is given to EffectCraft first, and the import used for that is undone.
- **Save:** Save to Library and `effect.document.save` file the project as a new `.ecproj` item whose sources are the footage, using the download EffectCraft offers on Save As.
- **AI edits:** `effect.document.edit` runs EffectCraft's commands on the open project; `effect.document.revert` takes the last one back with its Undo. `effect.document.look` returns the composition's picture, or the window while there is no composition.

Known limits:

- EffectCraft 0.27.0 reopens a project it saved with "Missing footage", also when it runs alone and has the file. File > Dependencies > Relink, or `footage.relink` with `{ "item": 1, "path": "/<name>" }`, mends it.
- Its own Save (Ctrl+S) downloads a file, as it does alone: EffectCraft hands nothing to the page that frames it. Studio learns of changes made by hand from the history, after a click or key press.
- Two different files with one name in the same editor tab share one file in EffectCraft: the later one replaces the earlier.
- Studio does not open another project over one with unsaved changes: it says so, and the owner saves first. EffectCraft itself replaces it without asking.
- Opening was tried with MP4 video (and one WAV in the build alone) only.
