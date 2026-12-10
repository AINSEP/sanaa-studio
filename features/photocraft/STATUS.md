# PhotoCraft module

An optional module that edits Library images with the PhotoCraft engine. It adds typed `photo.*` tools and an Adjust panel in Canvas's inspector. Every edit saves a new Library image with provenance (source asset, operation, normalized parameters, engine ID and version). The original is never modified.

## State (M4, M6)

- Production uses a native adapter, `apps/server/src/adapters/photocraft/`. It launches the separately installed, unmodified `photocraft-cli` 0.24.5 with an argument array, no shell, an empty `PATH` and a locale-only environment. The feature code never starts a process itself.
- **Where Sanaa finds it:** `SANAA_PHOTOCRAFT_PATH`, which must be absolute; when it is set and wrong, Sanaa fails closed with no fallback. Otherwise `<data folder>/engines/photocraft/0.24.5/photocraft-cli` (`.exe` on Windows). `PATH` is never searched.
- **Which versions:** the program must be a regular executable whose `--version` reports 0.24.5 or a later 0.24.x; 0.25 is refused. The check is cached for the exact file (real path, size, times, inode and mode), runs once for concurrent callers, never throws and times out after 15 s.
- **Without a usable program:** adding PhotoCraft reports that it is unavailable and registers nothing; edits and `inspect` refuse as unavailable with install instructions. Add uses a cheap synchronous presence check (`PhotoEngine.presence`), because a module's `contribute` must not block.
- **Each edit:**
  - The Library file is copied (cloned where possible) into the job's staging as `source.png|jpg|webp`, from a closed MIME allow-list. Its header must match its type and be at most 32 megapixels.
  - One `run` launch applies every step and writes exactly the requested output. Every launch passes `--no-gpu` and an explicit `--format` (`jpeg` becomes `jpg`); `--quality` is passed only for JPEG and WebP. `--in-place` and `--approve-high-memory` are never passed.
  - `TMPDIR` points inside staging. The time limit is 120 s and stdout is capped at 1 MiB.
- **Output checks:** the output must be a regular non-empty file of at most 256 MB. Its header is read in-process: the format must match and the size must be at most 8192 px a side and 32 megapixels.
- **Progress** is completed commands / (steps + 1), read from the per-command JSON lines, with lines split across chunks handled.
- **Failures:** a program's `error:` exit is a refusal the owner can fix. A crash, a signal or any other exit is an incident; its stderr tail goes to logs, never to the AI.
- **Stopping:** cancel, timeout and Remove stop the program's whole process group (SIGTERM, then SIGKILL). Settling after a stop sends SIGKILL to the group again, so a member that ignored SIGTERM cannot outlive the program. If a leftover child still holds the output 2 s after the program exits, the pipes are closed, the program's own exit decides the result and the group is killed. Staging is removed only after the program has exited. Windows has no tree kill.
- **Inspections:** at most two run at once. A caller that aborts while queued leaves the queue without launching anything. Removing the module aborts in-flight inspections and waits for them, as it does for edit jobs; the module tracks them (`src/inspections.ts`), so any engine gets this.
- **Shared process runner:** the server's runner is now shared (`apps/server/src/adapters/process.ts`). FFmpeg keeps its messages on it, except that an FFmpeg crash by signal is now an incident instead of a refusal.
- **Crop sizes:** crop plans (`photo.crop`, and `photo.run_command` with `image.crop`) check bounds against the size from `engine.inspect`, because PhotoCraft works on the EXIF-oriented image.
- **The AI** reaches PhotoCraft only through Sanaa's `photo.*` tools, never through PhotoCraft's own MCP server.

## Installing the engine (M5)

- **From the Modules tab.** PhotoCraft's row offers Install with the download size (143 MB). The owner sees a progress bar through the phases downloading, verifying, unpacking, checking and done, and can cancel. When the download succeeds, Studio adds the module. Remove takes the module out first, then deletes the engine. A confirm dialog says how much space this frees, and the agent cannot confirm it.
- **What is downloaded.** The artifact is plain data in `engine-artifact.ts`: the pinned 0.24.5 macOS universal release zip from PhotoCraft's GitHub releases, with its exact size, SHA-256 and unpacked size. Linux and Windows have no build yet, so their row says the engine is not available on this platform yet.
- **Tools.** `modules.engine.install`, `modules.engine.job.get` and `modules.engine.cancel` are owner-only: the agent catalog does not list them, and the server refuses them on agent calls. Only one download runs per module, and a module cannot be added while its engine is downloading or being removed. An engine that is already installed is never downloaded again; to repair one, Remove it and install again. Jobs are kept in memory only.
- **Download rules** (`apps/server/src/adapters/engines/`):
  - HTTPS only, checked again at every redirect hop, with at most 5 redirects.
  - Connect timeout 30 s and idle timeout 60 s.
  - Free space is checked first: download size + unpacked size + 64 MiB.
  - The download streams into `<data folder>/engines/.staging/`. The length must match exactly, and the SHA-256, computed while streaming, must match before anything is unpacked.
- **Unpacking rules.** The zip is refused before anything is placed if any entry:
  - has an absolute path, `..`, a backslash, a drive letter or an empty segment;
  - is a symlink, a device, encrypted, or uses a method other than stored or deflate;
  - is a duplicate, collides by case or Unicode form, or lies outside the one expected top folder.
  The archive may hold at most 256 entries and 512 MiB, counted from the bytes actually written. Files are placed flat (notices kept): mode 0755 for `photocraft-cli`, 0644 for everything else.
- **Finishing.** `photocraft-cli --version` must report exactly `photocraft-cli 0.24.5`. The folder is then renamed into `engines/photocraft/0.24.5/`. An existing copy is moved to `engines/.trash/` and deleted. Startup sweeps `.staging/` and `.trash/`.
- **A custom path wins.** When `SANAA_PHOTOCRAFT_PATH` is set, the row says Sanaa is using a custom engine path. Install is not offered, and Remove leaves that program alone.
- **Missing engine.** If the module was added but its engine is gone, its row says so and offers Install again. `photo.*` refusals point the owner to the Modules tab.

## Any command (M6)

Agents can run any reviewed PhotoCraft command as a guarded fallback. The ten typed commands, and `photo.adjust`, `photo.crop`, `photo.resize` and `photo.export`, still use `run` mode exactly as before.

- **Catalog.** `catalog/0.24.5.json` lists every command PhotoCraft 0.24.5 offers in headless mode: ID, label, PhotoCraft's parameter doc, and Sanaa's verdict with a reason. It is generated by `pnpm photocraft:catalog --program <absolute path>` (or with `SANAA_PHOTOCRAFT_PATH` set) from `command_list`, and classified by `src/command-policy.ts`. Classification is deny by default: a command no rule reviews is `unreviewed` and refused. A test fails if the committed catalog disagrees with the policy or has an unreviewed command. A command ID not in the running version's catalog is refused, and an engine version with no committed catalog runs typed commands only.
- **Input.** `photo.run_command` takes either the typed `{command, params}` or `{steps: [{command, params}], format?}` with 1 to 8 steps. The tool's input schema checks every step before an approval card can appear, and a refusal names the field and the reason:
  - the command must be allowed by `src/command-policy.ts`;
  - its parameters are at most 16 KB of JSON and 8 levels deep, and all steps together at most 32 KB;
  - names have no character in Unicode categories Cc, Cf, Cs, Zl or Zp; values have none either (tab and line feed aside), and no invisible filler or variation selector (U+034F, U+115F, U+1160, U+17B4–17B5, U+180E, U+3164, U+FFA0, U+FE00–FE0F, U+E0100–E01EF). Lone surrogates count as Cs;
  - no parameter name, at any depth, has a word (split at camelCase and at `_`, `.`, `-`) from `path(s)`, `file(s)`, `filename(s)`, `filepath(s)`, `folder(s)`, `dir(s)`, `directory`/`directories`, `url(s)`, `uri(s)`, `src` or `href`;
  - `profile` must be one of PhotoCraft's built-in profile names (`working`, `srgb`, `display-p3`, … from its parameter docs), never a path;
  - a number under a key with the word `width`, `height`, `size`, `radius`, `distance`, `length` or `spread` is at most 8192 either way, and under `scale`, `percent` or `zoom` at most 1000;
  - at most 2 steps duplicate layers or channels (`layer.duplicate`, `channel.duplicate`), so copying cannot double memory at every step.
  When the job starts, each step must also be in the running version's catalog. PhotoCraft validates the meaning of each parameter itself and refuses unknown ones.
- **Discovery.** `photo.list_commands {query?, cursor?, limit ≤ 50}` searches IDs and labels and pages by ID, returning `id`, `label` and `allowed`. `photo.describe_command {id}` returns PhotoCraft's parameter doc, the block reason, and the JSON Schema of a typed command.
- **Approval.** Agent calls wait for the owner's approval per call. The approval card shows the whole input as escaped plain text, so every step's canonical ID and parameters are visible; the size and hidden-character limits keep it readable and honest. The card's title is the tool's fixed label (`Run a PhotoCraft command`): approval labels are static in Sanaa's tool contract, so the step IDs are not in the title yet.
- **Engine.** A new port method, `PhotoEngine.runAny`, has one adapter (`apps/server/src/adapters/photocraft/headless.ts`). Each job launches `photocraft-cli mcp --headless --no-gpu --automation-read-root <staging>/in --automation-write-root <staging>/out`, which applies PhotoCraft's own guard against commands that use ambient file paths. `HOME`, `USERPROFILE` and the working directory are `<staging>/home`; `APPDATA`, `LOCALAPPDATA`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME` are folders inside it, and `TMPDIR`, `TEMP` and `TMP` are `home/tmp`. On macOS, lookups through `getpwuid` or CoreFoundation ignore these variables and still find the real home folder; there is no sandbox yet. It uses the shared process runner (argument array, no shell, empty `PATH`, own process group, SIGTERM then SIGKILL), now with an optional stdin pipe and working directory. The adapter checks that the server is `photocraft` at exactly the catalog's version, opens `source.<ext>`, runs each step with `command_run`, and exports document 0 flattened with `doc_export` (never `doc_save`). It then closes stdin, waits 1.5 s and kills the group. The output goes through the same checks as `run` mode.
- **Limits.** 180 s for the whole job and 60 s for each request; stdout at most 8 MiB, with one line at most 2 MiB, measured before it is parsed; an 8 KiB stderr tail for logs only; PhotoCraft's messages are cut at 600 characters.
- **Protocol.** Notifications from PhotoCraft are ignored. Its own requests are answered: `ping` with an empty result, anything else with JSON-RPC error -32601, so no request is left waiting. A reply with `error` other than null is an error.
- **Failures.** A guard refusal, a bad parameter or a JSON-RPC -32602 (invalid params) error refuses as `invalid_input` with `Step N (id):` and PhotoCraft's message. A crash, a line that is not JSON-RPC or is too long, an unexpected reply, any other JSON-RPC error (logged with its code and message), a wrong output format or an early exit is an incident. A different running version refuses as unavailable.
- **Provenance** records `photo.run_command`, the steps, the export format and the engine ID and version.

### Block-list

382 of 961 commands are blocked and 579 are allowed; none are unreviewed. Families are blocked even where PhotoCraft's guard would refuse a path, so a later engine change cannot open them by accident.

| Blocked | Count | Why |
| --- | --- | --- |
| `file.*` | 14 | Opens, saves, prints, exports or closes files; Sanaa stages the only file. |
| `prefs.*`, `edit.preferences.*` | 22 | App preferences. |
| `*.presets.*` | 54 | Preset libraries are loaded and saved as files. |
| `actions.*` | 31 | Records or plays actions. |
| `plugin.*`, `file.scripts.*`, `file.automate.*` | 4 | Plug-ins and scripts. |
| `edit.copy`, `edit.paste`, `edit.purge.*` and similar | 14 | System clipboard or app memory; copy and paste work in headless mode. |
| Swatches and patterns | 16 | Libraries that outlive the edit. |
| Brush, shape, pattern and style definitions, fonts, type defaults | 14 | Libraries and defaults that outlive the edit. |
| `layer.exportAs`, `layer.quickExportAsPng` | 2 | Export files. |
| Video layers, timeline | 17 | Sanaa exports one still image. |
| Smart objects and smart filters | 30 | Can embed or link outside files. |
| Variables, `image.applyDataSet` | 4 | Data sets read outside data. |
| Measurement Log | 4 | Writes a log. |
| `jobs.*`, `session.*`, `command.*` | 4 | The automation session itself. |
| New, switched or reordered documents (`image.duplicate`, `layer.copyToDocument`, `channel.split`…) | 10 | Sanaa exports only the source document. |
| `view.*`, `move.*`, workspace, menu and shortcut settings, panel state | 43 | Desktop interface with no effect on the image. |
| Brush shortcuts (`tools.next…`) | 9 | Use `tools.setBrush`. |
| Slices | 8 | Carry links and export settings. |
| Canvas and geometry: `image.imageSize`, `image.canvasSize`, `image.crop`, `image.perspectiveCrop`, `image.revealAll`, `image.rotation.arbitrary`, `image.mode.bitmap`, `edit.transform` with `again`, `againCopy` and the warps, `edit.contentAwareScale`, the puppet and perspective warps, path, selection and symmetry transforms, `paint.contentAwareMove`, `cloneSource.set`, `path.toShape`, `select.convertToShape`, `shape.create`/`edit`, artboards, frames, `layer.selectInRect` | 37 | Can grow the canvas or a layer past 8192 px or 32 MP before the output check runs, and memory limits cannot be enforced on macOS. Crop and resize stay available as `photo.crop`, `photo.resize` and the typed `image.crop` and `image.imageSize`. Flips and 90° and 180° rotations stay allowed. |
| Read-only: `document.inspect`, `document.pixel`, `document.sampleColor`, `*.list`, `*.info`, `*.get`, `edit.profileInfo`, `image.detectFaces`, `layer.layerStyle.defaultFor` | 21 | A job returns only the image, so their output is thrown away; they only widen what is exposed. |
| `image.analysis.*`, `count.*` | 14 | Measurements and count markers never reach the exported image. |
| `layer.xmpMetadata`, `notes.*` | 5 | Would let an agent write lasting text into an asset's metadata. |
| `type.fonts`, `type.resolveMissingFonts`, `type.replaceAllMissingFonts` | 3 | Go through the system font store. |
| `edit.checkSpelling`, `history.options` | 2 | The user dictionary and History preferences outlive the edit. |

`history.*` (except its options), filters, adjustments, layers, selections, paint, type, paths and channels are allowed. The AI selection and removal commands stay allowed: they load no models and use no network.

**Known limit.** Memory is bounded by the checks above, not measured. New layers add one canvas-sized buffer each (at most 7 in a job), and a 32-bit document uses 16 bytes a pixel, so a job may still use a few GB. A watchdog that stops a job over a memory budget would close this.

### Qualification of headless mode (0.24.5, macOS)

Run by hand on throwaway images, and through the adapter itself:

- Headless mode lists 961 commands; the 79 CLI-only IDs that take ambient paths are absent.
- Unknown commands, unknown parameters (`unknown parameter 'bogus' (expected: radius)`), wrong types and out-of-range values are refused with clear messages.
- The guard refuses ambient paths in values: `image.mode.rgb {profile: "/etc/hosts"}`, `.icc` paths in `edit.assignProfile` and `edit.profileInfo`, and `file.open`.
- `doc_export` refuses `../` paths and missing document indexes. After `image.duplicate`, `index: 0` still exports the source.
- `prefs.set` changed a value for the session only: a new session read the default again, and nothing was written under `home/`.
- A blur and invert job took about 0.2 s; single-step jobs took about 50 ms. The program exits by itself when stdin closes.
- Through the adapter: PNG, JPEG and WebP results; guard and parameter refusals came back as `invalid_input` with PhotoCraft's message; a canvas over 8192 px was refused by the output check; staging was empty after each failure.

## Qualification against photocraft-cli 0.24.5

These checks were run by hand on throwaway images with the macOS universal release.

- **EXIF orientation.** `info` and `run` both work on the oriented image: a 32 × 24 JPEG with orientation 6 is reported and exported as 24 × 32. A crop that fits the raw size but not the oriented size silently extends the canvas instead of failing. This is why crop plans measure with `inspect`.
- **Metadata.** The engine keeps EXIF, including GPS and maker notes, and XMP in JPEG, WebP and PNG output, with Orientation reset to 1. ICC profiles are kept byte for byte, and JPEG output gains an ICC profile when the source had none. Sanaa removes the location data before filing (see below); a JPEG export with GPS, run through the real CLI and then Sanaa's scrub, came out with no GPS, maker note or XMP, its capture date and ICC profile intact, and still decoded.
- **Large sources.** PhotoCraft does not refuse sources over 32 megapixels. A 36 MP PNG ran in under half a second, and a 256 MP PNG ran in 3.4 s with a peak of about 1.2 GB. Sanaa's own 32 MP input check is the only guard.
- **Bad input.** A non-image exits 1 with `error: codec: unrecognized image format`.
- **Commands.** All ten allow-listed command IDs and their parameter ranges match `photocraft-cli commands <ID>`. `image.imageSize` clamps a 0 size to 1 instead of refusing; Sanaa's schema refuses it first.
- **Environment.** The program runs with an empty environment apart from the locale.

## Tools

| Tool | Risk | Notes |
| --- | --- | --- |
| `photo.list_commands` | read | Engine status and one page of matching catalog commands (`id`, `label`, `allowed`). |
| `photo.describe_command` | read | One command's parameter doc, block reason and, for typed commands, JSON Schema. |
| `photo.inspect` | read | The size of a Library image. |
| `photo.job.get` | read | Job state. Studio follows it through `/api/job-events/<id>?tool=photo.job.get`. |
| `photo.job.cancel` | write | Cancels a queued or running edit. An edit that is already saving finishes. |
| `photo.adjust` | write | Brightness, contrast and saturation in one Apply. |
| `photo.crop` | write | A rectangle in source pixels that must lie inside the image. |
| `photo.resize` | write | At most 8192 px a side and 32 megapixels. |
| `photo.export` | write | PNG, JPEG or WebP copy. |
| `photo.run_command` | write | A typed command with a strict schema, or up to 8 allowed catalog commands through headless mode. |

Agent calls to the edit tools wait for the owner's approval. The owner's own Apply runs directly.

## Known limits

These are accepted for now:

- **Swap between check and launch.** The program is verified, then launched by path, so it could be replaced in between. Doing that already needs write access to Sanaa's data folder, or control of `SANAA_PHOTOCRAFT_PATH`.
- **Truncated output.** Output checks read only the image header, so a file truncated after a valid header passes. The Library decodes the image when it publishes it, and that decode is the backstop.
- **Misleading failures.**
  - A crash while running `--version` is reported as "reinstall" advice.
  - Only the last 8 KiB of stderr is kept. If a program prints more than that after its `error:` line, the line is lost and its refusal is recorded as an incident.
- **Parameters named like paths.** The key check also refuses in-document names that are not files: vector `path` in new fill and adjustment layers, `path.set`, `shape.create` and vector masks, plus `colorLookup` `file`, `lensCorrection` `profilePath` and `displace` `mapPath`. Those commands still run without the parameter.
- **`profile` is allowed.** A built-in profile name is valid; PhotoCraft's guard refuses a profile path, as checked above.
- **Not verified:** whether headless mode reads the real user library (preferences, color profiles) outside `HOME`. Sanaa sets `HOME`; PhotoCraft may still read system locations.
- **One catalog.** Only 0.24.5 has a catalog; any other 0.24.x runs typed commands only until its catalog is generated and reviewed.

## Still to do

- **Engine builds for Linux and Windows**, once PhotoCraft publishes them, and engine updates beyond the pinned version.
- **Location removal limits.** Edited copies are filed without location data unless the owner turns off **Settings › Privacy › Remove location data from edited photos** (`studio.settings.set`, owner only). The host does this in the module publish step, without re-encoding, and keeps only what is on an allowlist: the image and colour data of each format (JFIF, ICC and Adobe segments in JPEG; colour, transparency and animation chunks in PNG and WebP) and a scrubbed EXIF block. Inside EXIF, IFD0, the Exif IFD and the Interop IFD keep only capture time, exposure, lens and colour tags; the thumbnail directory is cut, and every other byte of the block is zeroed. So GPS, maker notes, XMP, IPTC, MPF, comments, every PNG text chunk, unknown chunks and trailing data go. The check after the scrub uses the same allowlists, and anything it cannot parse safely is refused, never filed. Still open: photos imported into the Library unedited are not scrubbed.
- **Rotated photos in the Library.** The Library stores the raw size of EXIF-rotated photos, so its size and the Adjust panel's preview can differ from what PhotoCraft edits. Only crop bounds use the engine's size today.
- **Windows.** The adapter is untested on Windows: process-group stop, the `.exe` path and the executable check.
- **Module database tables** are still deferred.

## Credits

PhotoCraft is open source under the MIT and Apache-2.0 licenses. Sanaa uses it as an unmodified, separately installed program.
