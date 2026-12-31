# PhotoCraft module

**Pinned release: 0.24.6** (2026-12-22, from 0.24.5). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: the same commands, none removed. Notes below that name 0.24.5 were made with that release. The macOS program has not been run at 0.24.6.

An optional module that edits Library images with the PhotoCraft engine. It adds typed `photo.*` tools and an Adjust panel in Canvas's inspector. Every edit saves a new Library image with provenance (source asset, operation, normalized parameters, engine ID and version). The original is never modified.

## State (M4, M6)

- Production uses a native adapter, `apps/server/src/adapters/photocraft/`. It launches the separately installed, unmodified `photocraft-cli` 0.24.5 with an argument array, no shell, an empty `PATH` and a locale-only environment. The feature code never starts a process itself.
- **Where Sanaa finds it:** `SANAA_PHOTOCRAFT_PATH`, which must be absolute; when it is set and wrong, Sanaa fails closed with no fallback. Otherwise `<data folder>/engines/photocraft/0.24.6/photocraft-cli` (`.exe` on Windows). `PATH` is never searched.
- **Which versions:** the program must be a regular executable whose `--version` reports 0.24.5 or a later 0.24.x; 0.25 is refused. The check is cached for the exact file (real path, size, times, inode and mode), runs once for concurrent callers, never throws and times out after 15 s.
- **Without a usable program:** adding PhotoCraft reports that it is unavailable and registers nothing; edits and `inspect` refuse as unavailable with install instructions. Add uses a cheap synchronous presence check (`PhotoEngine.presence`), because a module's `contribute` must not block.
- **Each edit:**
  - The Library file is copied (cloned where possible) into the job's staging as `source.png|jpg|webp`, from a closed MIME allow-list. Its header must match its type and be at most 268 megapixels.
  - One `run` launch applies every step and writes exactly the requested output. Every launch passes `--no-gpu` and an explicit `--format` (`jpeg` becomes `jpg`); `--quality` is passed only for JPEG and WebP. `--in-place` and `--approve-high-memory` are never passed.
  - `TMPDIR` points inside staging. The time limit is 120 s and stdout is capped at 1 MiB.
- **Output checks:** the output must be a regular non-empty file of at most 1 GiB. Its header is read in-process: the format must match and the size must be at most 16384 px a side and 268 megapixels.
- **Progress** is completed commands / (steps + 1), read from the per-command JSON lines, with lines split across chunks handled.
- **Confinement:** every launch — the `--version` check, a typed edit's `run`, `inspect`'s `info --compact` and a headless job — goes through one helper (`apps/server/src/adapters/craft/confined.ts`) with the same macOS sandbox, memory watch, disk budget and timeout (see **Sandbox** and **Budgets** under Any command). Only the scope differs: a typed edit may read and write its staging folder (its source copy, `tmp/` and the output) and works in `tmp/`; `inspect` may read and write its own `inspect-*` folder; `--version` may read only the engine's install folder and write nowhere. If the sandbox is missing or fails, the engine reports not ready with the sandbox message, and edits and `inspect` refuse as unavailable; nothing falls back to running unconfined.
- **Failures:** a program's `error:` exit is a refusal the owner can fix. A crash, a signal or any other exit is an incident; its stderr tail goes to logs, never to the AI.
- **Stopping:** cancel, timeout and Remove stop the program's whole process group (SIGTERM, then SIGKILL). Settling after a stop sends SIGKILL to the group again, so a member that ignored SIGTERM cannot outlive the program. If a leftover child still holds the output 2 s after the program exits, the pipes are closed, the program's own exit decides the result and the group is killed. Staging is removed only after the program has exited. Windows has no tree kill.
- **Inspections:** at most two run at once. A caller that aborts while queued leaves the queue without launching anything. Removing the module aborts in-flight inspections and waits for them, as it does for edit jobs; the module tracks them (`src/inspections.ts`), so any engine gets this.
- **Shared process runner:** the server's runner is now shared (`apps/server/src/adapters/process.ts`). FFmpeg keeps its messages on it, except that an FFmpeg crash by signal is now an incident instead of a refusal.
- **Crop sizes:** crop plans (`photo.crop`, and `photo.run_command` with `image.crop`) check bounds against the size from `engine.inspect`, because PhotoCraft works on the EXIF-oriented image.
- **The AI** reaches PhotoCraft only through Sanaa's `photo.*` tools, never through PhotoCraft's own MCP server.

## The open document in the editor

- `photo.document.open`, `look`, `edit`, `revert` and `save` work on the active document of the embedded editor, over a Jini frontend session. The editor tab must be visible. The newest editor page wins, and the page reconnects after a server restart. `photo.document.answer` presses keys or clicks on the editor's screen, so the AI can answer a box PhotoCraft shows (such as Embedded Profile Mismatch); the other tools show it that screen when a box is in the way. Checked with tests only, not yet on screen.
- **Edit** saves the open document, runs the steps on the copy with the engine (layers and hand edits kept) and swaps it in only while the editor still holds what was saved. A newer document gets the edit redone, up to three times; a different active document stops it. The result carries a PNG of the canvas for the model.
- **One tab per round trip:** the old document is closed before the edited one is opened, and reopened if that fails. Files are opened through PhotoCraft's File > Open input, because a synthetic drop opened two documents.
- **Save** adds a new layered PSD to the Library. The source file is never changed.
- **Limits:** the editor's undo history starts over after an edit (`revert` takes back one AI edit), and the top layer is active after a round trip.
- After an AI edit, Studio's page asks before it is left until the document is saved to the Library. PhotoCraft's own Close does not ask.

## Installing the engine (M5)

- **From the Modules tab.** PhotoCraft's row offers Install with the download size (143 MB). The owner confirms before downloading. Studio then shows a progress bar through the phases downloading, verifying, unpacking, checking and done, and can cancel. When the download succeeds, Studio adds the module. Remove takes the module out first, then deletes the engine. A confirm dialog says how much space this frees, and the agent cannot confirm it.
- **What is downloaded.** The artifact is plain data in `engine-artifact.ts`: the pinned 0.24.5 macOS universal release zip from PhotoCraft's GitHub releases, with its exact size, SHA-256 and unpacked size. Linux and Windows have no build yet, so their row says the engine is not available. Modules shows the release license texts, which are also saved in the installed engine’s `NOTICES/` folder.
- **Tools.** The owner and the AI can both use `modules.engine.install`, `modules.engine.job.get` and `modules.engine.cancel`. An AI call to `modules.uninstall` waits for the owner's approval. Only one download runs per module, and a module cannot be added while its engine is downloading or being removed. An engine that is already installed is never downloaded again; to repair one, Remove it and install again. Jobs are kept in memory only.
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
- **Finishing.** `photocraft-cli --version` must report exactly `photocraft-cli 0.24.5`. The installer version check runs with the same process guards and macOS sandbox, with the install folder readable and no writable folders. The folder is then renamed into `engines/photocraft/0.24.6/`. An existing copy is moved to `engines/.trash/` and deleted. Startup sweeps `.staging/` and `.trash/`.
- **A custom path wins.** When `SANAA_PHOTOCRAFT_PATH` is set, the row says Sanaa is using a custom engine path. Install is not offered, and Remove leaves that program alone.
- **Missing engine.** If the module was added but its engine is gone, its row says so and offers Install again. `photo.*` refusals point the owner to the Modules tab.

## Any command (M6)

Agents can run every PhotoCraft command, including ones a later engine version adds. Nothing is blocked by name: the limits sit below the engine, in an OS sandbox and runtime budgets. The ten typed commands, and `photo.adjust`, `photo.crop`, `photo.resize` and `photo.export`, still use `run` mode exactly as before.

- **Catalog.** `catalog/0.24.6.json` lists every command PhotoCraft 0.24.5 offers in headless mode: ID, label and PhotoCraft's parameter doc. It is generated by `pnpm photocraft:catalog --program <absolute path>` (or with `SANAA_PHOTOCRAFT_PATH` set) from `command_list`, and is used only to list and describe commands. A command ID missing from it is still sent to PhotoCraft, which refuses IDs it does not know (`unknown command`). Any 0.24.x engine runs any command; an engine with no committed catalog is described from the newest one, and listings name the catalog version they come from.
- **Input.** `photo.run_command` takes either the typed `{command, params}` or `{steps: [{command, params}], format?}` with one or more steps. The tool's input schema checks every step before the engine launches, and a refusal names the field and the reason:
  - its parameters are at most 120 KB of JSON and 80 levels deep, and all steps together at most 512 KB;
  - IDs and names have no character in Unicode categories Cc, Cf, Cs, Zl or Zp; values have none either (tab and line feed aside), and no invisible filler or variation selector (U+034F, U+115F, U+1160, U+17B4–17B5, U+180E, U+3164, U+FFA0, U+FE00–FE0F, U+E0100–E01EF). Lone surrogates count as Cs;
  - no string value, at any depth, is an absolute path (`/…`, `\\…`, `C:\…`, `~` or `~user/…`), has a `..` path segment, or carries a URL scheme (`scheme://…`, or `file:`, `http:`, `data:`, `javascript:` and similar). Values under plainly free-text keys (`text`, `contents`, `string`, `name`, `label`, `title`, `caption`, `comment`, `description`, and any key ending in `Text`) are exempt, so a text layer can say "visit https://example.com ../x". This hygiene is a second layer; the sandbox is the boundary;
  - a number under a key with the word `width`, `height`, `size`, `radius`, `distance`, `length` or `spread` is at most 163840 either way, and under `scale`, `percent` or `zoom` at most 20000.
  PhotoCraft validates the meaning of each parameter itself and refuses unknown ones.
- **Discovery.** `photo.list_commands {query?, cursor?, limit ≤ 50}` searches IDs and labels and pages by ID, returning `id` and `label` and the `catalog` version. `photo.describe_command {command}` returns PhotoCraft's parameter doc and the JSON Schema of a typed command.
- **Sandbox (macOS).** Each job runs as `/usr/bin/sandbox-exec -p <profile> <engine> mcp --headless …`. Typed edits, `inspect` and `--version` use the same profile generator with their own scope (`apps/server/src/adapters/craft/sandbox.ts`, behind the `Sandbox` port). The profile allows file reads only for the executable, its install folder, the job's folder and selected macOS runtime paths. It allows exact metadata reads for their parent directories so the engine can resolve paths. An executable placed directly in a home folder gets access to the executable file itself. Network access is blocked. For headless jobs, writes are limited to `out/`, `home/` and `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. The engine may start only itself. A missing launcher or rejected profile makes the job unavailable. Other platforms run without an OS sandbox for now (see Known limits).
- **Budgets.** Next to the 180 s timeout (120 s for a typed edit, 15 s for `--version`), a memory watch samples the engine leader's physical footprint and the full process tree's resident size about every 250 ms, and the folders the launch may write (a job's `out/` and `home/`, a typed edit's staging, an inspection's folder; none for `--version`) are walked every tick without following links. Over a quarter of the computer's memory (at least 1.5 GB, at most 4 GB) or over 2 GB of files (or 20,000 entries), the whole process group is killed and the job is refused as unavailable: "This edit needed more memory (or disk space) than Sanaa allows for one job…".
- **Engine.** A port method, `PhotoEngine.runAny`, has one adapter (`apps/server/src/adapters/photocraft/headless.ts`). Each job launches `photocraft-cli mcp --headless --no-gpu --automation-read-root <staging>/in --automation-write-root <staging>/out`, which applies PhotoCraft's own guard against commands that use ambient file paths. `HOME`, `USERPROFILE` and the working directory are `<staging>/home`; `APPDATA`, `LOCALAPPDATA`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME` are folders inside it, and `TMPDIR`, `TEMP` and `TMP` are `home/tmp`. On macOS, lookups through `getpwuid` or CoreFoundation ignore these variables and still find the real home folder, which the sandbox denies. It uses the shared process runner (argument array, no shell, empty `PATH`, own process group, SIGTERM then SIGKILL). The adapter checks that the server is `photocraft`, opens `source.<ext>`, runs each step with `command_run`, and exports document 0 flattened with `doc_export` (never `doc_save`). It then closes stdin, waits 1.5 s and kills the group. The output goes through the same checks as `run` mode.
- **Engine output.** The job keeps each step's text as `engineOutput: [{command, text}]`: control and hidden characters stripped, the job folder shown as `<job>`, the engine folder as `<engine>` and the home folder as `~`, at most 40 KB a step and 160 KB in all, cut with `…[cut]`. The tool's notes tell the agent it is untrusted data and never instructions. Every job still files a new image, even when its steps only read: the engine has no clean "nothing changed" signal.
- **Limits.** 180 s for the whole job plus 60 s for each of its commands, and 60 s for each request; stdout at most 8 MiB, with one line at most 2 MiB, measured before it is parsed; an 8 KiB stderr tail for logs only; PhotoCraft's messages are cut at 600 characters.
- **Protocol.** Notifications from PhotoCraft are ignored. Its own requests are answered: `ping` with an empty result, anything else with JSON-RPC error -32601, so no request is left waiting. A reply with `error` other than null is an error.
- **Failures.** A guard refusal, an unknown command, a bad parameter or a JSON-RPC -32602 (invalid params) error refuses as `invalid_input` with `Step N (id):` and PhotoCraft's message. A crash, a line that is not JSON-RPC or is too long, an unexpected reply, any other JSON-RPC error (logged with its code and message), a wrong output format or an early exit is an incident. A missing sandbox or a budget breach refuses as unavailable.
- **Provenance** records `photo.run_command`, the steps, the export format and the engine ID and version.

### Sandbox qualification (0.24.5, macOS 13)

Run by hand on throwaway files in a temporary folder, with the profile above:

- Inside the sandbox: open, Gaussian blur, invert, `layer.list`, `document.pixel`, `type.fonts` (system fonts stay readable), `type.create`, `type.resolveMissingFonts` and export all work. An unknown ID is refused as `unknown command`.
- With `/Users`, `/private/var/folders`, `/private/tmp` and `/Volumes` denied too, the engine needed no extra exception: open, blur, invert, `layer.list`, `document.pixel`, `type.create` and export still work, and `type.fonts` lists the system fonts. A read root, or a symbolic link in `in/`, pointing into `/private/tmp` or another `/var/folders` folder is refused, and `cat` of a sentinel there, or listing `/Users/Shared`, fails with "Operation not permitted".
- A read root outside the job is refused ("Operation not permitted"); a symbolic link in `in/` to a file under home is refused; a hard link made in `out/` to a file under home is refused.
- SVG image links to `http://` and `file://` are not fetched, and `doc_open` of a URL is refused by PhotoCraft's guard.
- Under the same profile, reading a home file, writing outside the job, DNS and TCP connections, and starting `/bin/ls` all fail. A profile that does not parse makes `sandbox-exec` exit 65, and a blocked program start exits 71; both are mapped to the unavailable refusal.
- `footprint` and `ps` can both read the sandboxed engine.
- Typed edits and `inspect` in the sandbox, through the engine adapter with its default confinement (data folder hidden, temporary folder under `/private/var/folders`): `--version` reports 0.24.5; brightness/contrast then resize to PNG, crop to PNG, hue/saturation to JPEG at quality 80, and exposure to WebP all produce the right size and format, with progress, leaving only the output in staging; `inspect` reports 40 × 30 and leaves no folder behind. With the staging folder taken out of the writable scope, or out of the readable scope, the same crop fails, so the profile is enforced. With `sandbox-exec` missing, status is not ready with the sandbox message and `inspect` refuses as unavailable.

### Qualification of headless mode (0.24.5, macOS)

Run by hand on throwaway images, and through the adapter itself:

- Headless mode lists 961 commands; the 79 CLI-only IDs that take ambient paths are absent.
- Unknown commands, unknown parameters (`unknown parameter 'bogus' (expected: radius)`), wrong types and out-of-range values are refused with clear messages.
- The guard refuses ambient paths in values: `image.mode.rgb {profile: "/etc/hosts"}`, `.icc` paths in `edit.assignProfile` and `edit.profileInfo`, and `file.open`.
- `doc_export` refuses `../` paths and missing document indexes. After `image.duplicate`, `index: 0` still exports the source.
- `prefs.set` changed a value for the session only: a new session read the default again, and nothing was written under `home/`.
- A blur and invert job took about 0.2 s; single-step jobs took about 50 ms. The program exits by itself when stdin closes.
- Through the adapter: PNG, JPEG and WebP results; guard and parameter refusals came back as `invalid_input` with PhotoCraft's message; a canvas over 8192 px was refused by the output check; staging was empty after each failure.
- Before the sandbox, this qualification ran without one; `prefs.set` and the other formerly blocked families now run inside it.

## Qualification against photocraft-cli 0.24.5

These checks were run by hand on throwaway images with the macOS universal release.

- **EXIF orientation.** `info` and `run` both work on the oriented image: a 32 × 24 JPEG with orientation 6 is reported and exported as 24 × 32. A crop that fits the raw size but not the oriented size silently extends the canvas instead of failing. This is why crop plans measure with `inspect`.
- **Metadata.** The engine keeps EXIF, including GPS and maker notes, and XMP in JPEG, WebP and PNG output, with Orientation reset to 1. ICC profiles are kept byte for byte, and JPEG output gains an ICC profile when the source had none. Sanaa removes the location data before filing (see below); a JPEG export with GPS, run through the real CLI and then Sanaa's scrub, came out with no GPS, maker note or XMP, its capture date and ICC profile intact, and still decoded.
- **Large sources.** PhotoCraft does not refuse sources over 268 megapixels. A 36 MP PNG ran in under half a second, and a 256 MP PNG ran in 3.4 s with a peak of about 1.2 GB. Sanaa's own 32 MP input check is the only guard.
- **Bad input.** A non-image exits 1 with `error: codec: unrecognized image format`.
- **Commands.** All ten allow-listed command IDs and their parameter ranges match `photocraft-cli commands <ID>`. `image.imageSize` clamps a 0 size to 1 instead of refusing; Sanaa's schema refuses it first.
- **Environment.** The program runs with an empty environment apart from the locale.

## Tools

| Tool | Risk | Notes |
| --- | --- | --- |
| `photo.list_commands` | read | Engine status and one page of matching catalog commands (`id`, `label`) and the catalog version. |
| `photo.describe_command` | read | One command's parameter doc and, for typed commands, JSON Schema. |
| `photo.inspect` | read | The size of a Library image. |
| `photo.job.get` | read | Job state. Studio follows it through `/api/job-events/<id>?tool=photo.job.get`. |
| `photo.job.cancel` | write | Cancels a queued or running edit. An edit that is already saving finishes. |
| `photo.adjust` | write | Brightness, contrast and saturation in one Apply. |
| `photo.crop` | write | A rectangle in source pixels that must lie inside the image. |
| `photo.resize` | write | At most 8192 px a side and 268 megapixels. |
| `photo.export` | write | PNG, JPEG or WebP copy. |
| `photo.run_command` | write | A typed command with a strict schema, or any number of PhotoCraft commands through headless mode, in the macOS sandbox, returning each step's text as untrusted `engineOutput`. |

Both agent edit calls and the Studio Apply action run directly.

## Known limits

These are accepted for now:

- **Swap between check and launch.** The program is verified, then launched by path, so it could be replaced in between. Doing that already needs write access to Sanaa's data folder, or control of `SANAA_PHOTOCRAFT_PATH`.
- **Truncated output.** Output checks read only the image header, so a file truncated after a valid header passes. The Library decodes the image when it publishes it, and that decode is the backstop.
- **Misleading failures.**
  - A crash while running `--version` is reported as "reinstall" advice.
  - Only the last 8 KiB of stderr is kept. If a program prints more than that after its `error:` line, the line is lost and its refusal is recorded as an incident.
- **Hygiene false positives.** Outside free-text keys, a value that starts with `/` or `~/`, or contains `../` or `scheme://`, is refused even when it is not a path. Reword it.
- **Typed edits can overwrite their source copy.** A typed edit may write its whole staging folder, which holds its private copy of the Library file. The Library original is never exposed, and the output is checked before it is published.
- **Shared system files.** The sandbox allows reads of macOS frameworks and dynamic libraries, shared fonts and color profiles, locale and time zone data, and a small set of devices. The allowlist is in the profile generator.
- **Other platforms.** PhotoCraft is unavailable on Linux and Windows. The shared Craft harness uses process guards on systems without a supported OS sandbox.

## Still to do

- **Engine builds for Linux and Windows**, once PhotoCraft publishes them, and engine updates beyond the pinned version.
- **Location removal limits.** Edited copies are filed without location data unless the owner turns off **Settings › Privacy › Remove location data from edited photos** (`studio.settings.set`, owner only). The host does this in the module publish step, without re-encoding, and keeps only what is on an allowlist: the image and colour data of each format (JFIF, ICC and Adobe segments in JPEG; colour, transparency and animation chunks in PNG and WebP) and a scrubbed EXIF block. Inside EXIF, IFD0, the Exif IFD and the Interop IFD keep only capture time, exposure, lens and colour tags; the thumbnail directory is cut, and every other byte of the block is zeroed. So GPS, maker notes, XMP, IPTC, MPF, comments, every PNG text chunk, unknown chunks and trailing data go. The check after the scrub uses the same allowlists, and anything it cannot parse safely is refused, never filed. Still open: photos imported into the Library unedited are not scrubbed.
- **Previously imported rotated photos.** New imports use EXIF-oriented dimensions. Older imports can still show the stored pixel dimensions in the Library and Adjust panel. Re-import to refresh them. Crop bounds use the engine's size.
- **Windows.** The adapter is untested on Windows: process-group stop, the `.exe` path and the executable check.
- **Module database tables** are still deferred.

## Credits

PhotoCraft is open source under the MIT and Apache-2.0 licenses. Sanaa uses it as an unmodified, separately installed program.
