# PhotoCraft module

An optional module that edits Library images with the PhotoCraft engine. It adds typed `photo.*` tools and an Adjust panel in Canvas's inspector. Every edit saves a new Library image with provenance (source asset, operation, normalized parameters, engine ID and version). The original is never modified.

## State (M4)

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

## Qualification against photocraft-cli 0.24.5

These checks were run by hand on throwaway images with the macOS universal release.

- **EXIF orientation.** `info` and `run` both work on the oriented image: a 32 × 24 JPEG with orientation 6 is reported and exported as 24 × 32. A crop that fits the raw size but not the oriented size silently extends the canvas instead of failing. This is why crop plans measure with `inspect`.
- **Metadata.** EXIF, including GPS, is kept in JPEG, WebP and PNG output, with Orientation reset to 1. ICC profiles are kept byte for byte, and JPEG output gains an ICC profile when the source had none.
- **Large sources.** PhotoCraft does not refuse sources over 32 megapixels. A 36 MP PNG ran in under half a second, and a 256 MP PNG ran in 3.4 s with a peak of about 1.2 GB. Sanaa's own 32 MP input check is the only guard.
- **Bad input.** A non-image exits 1 with `error: codec: unrecognized image format`.
- **Commands.** All ten allow-listed command IDs and their parameter ranges match `photocraft-cli commands <ID>`. `image.imageSize` clamps a 0 size to 1 instead of refusing; Sanaa's schema refuses it first.
- **Environment.** The program runs with an empty environment apart from the locale.

## Tools

| Tool | Risk | Notes |
| --- | --- | --- |
| `photo.list_commands` | read | Engine status plus the allow-listed commands and their parameter JSON Schemas. |
| `photo.inspect` | read | The size of a Library image. |
| `photo.job.get` | read | Job state. Studio follows it through `/api/job-events/<id>?tool=photo.job.get`. |
| `photo.job.cancel` | write | Cancels a queued or running edit. An edit that is already saving finishes. |
| `photo.adjust` | write | Brightness, contrast and saturation in one Apply. |
| `photo.crop` | write | A rectangle in source pixels that must lie inside the image. |
| `photo.resize` | write | At most 8192 px a side and 32 megapixels. |
| `photo.export` | write | PNG, JPEG or WebP copy. |
| `photo.run_command` | write | Only the allow-listed command IDs, each with a strict parameter schema. |

Agent calls to the edit tools wait for the owner's approval. The owner's own Apply runs directly.

## Known limits

These are accepted for now:

- **Swap between check and launch.** The program is verified, then launched by path, so it could be replaced in between. Doing that already needs write access to Sanaa's data folder, or control of `SANAA_PHOTOCRAFT_PATH`.
- **Truncated output.** Output checks read only the image header, so a file truncated after a valid header passes. The Library decodes the image when it publishes it, and that decode is the backstop.
- **Misleading failures.**
  - A crash while running `--version` is reported as "reinstall" advice.
  - Only the last 8 KiB of stderr is kept. If a program prints more than that after its `error:` line, the line is lost and its refusal is recorded as an incident.

## Still to do

- **Engine builds for Linux and Windows**, once PhotoCraft publishes them, and engine updates beyond the pinned version.
- **Privacy on export.** Exports keep the source's EXIF, including GPS location. Decide whether to strip location or ask before sharing.
- **Rotated photos in the Library.** The Library stores the raw size of EXIF-rotated photos, so its size and the Adjust panel's preview can differ from what PhotoCraft edits. Only crop bounds use the engine's size today.
- **Windows.** The adapter is untested on Windows: process-group stop, the `.exe` path and the executable check.
- **Module database tables** are still deferred.

## Credits

PhotoCraft is open source under the MIT and Apache-2.0 licenses. Sanaa uses it as an unmodified, separately installed program.
