# Craft engine install and run on Linux x64, 2026-12-19

Baseline `adee2a7` on Codex Cloud. The source launcher was compiled with the repository's launcher script. Studio's production composition used the real release installer, the existing Bubblewrap confinement and an isolated data directory. The application dispatcher called tools as the owner. There was no AI chat.

The install column comes from `modules.engine.install` and `modules.engine.job.get`. A `succeeded` job includes pinned download size and SHA-256 verification, archive extraction, a confined version check and module activation. Twelve verified installations were copied into isolated hosts, which enabled their modules through `modules.install` and invoked one module tool each. DesignCraft ran through installation, activation and job dispatch in one host after the initial installer host removed its data during the copy. A blocked output check means the job yielded no result asset ID.

| Engine | Install | Run | Output check | Failure detail |
| --- | --- | --- | --- | --- |
| anicraft | Pass | Fail (`anim.export`) | Blocked | `AniCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| deckcraft | Pass | Fail (`deck.export`) | Blocked | `DeckCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| designcraft | Pass | Fail (`design.export`) | Blocked | `DesignCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| effectcraft | Pass | Fail (`effect.export`) | Blocked | `EffectCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| figcraft | Pass | Fail (`fig.export`) | Blocked | `FigCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| filmcraft | Pass | Fail (`film.trim`) | Blocked | `FilmCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| lightcraft | Pass | Fail (`light.apply`) | Blocked | `LightCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| materialcraft | Pass | Fail (`material.generate`) | Blocked | `MaterialCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| pdfcraft | Pass | Fail (`pdf.export`) | Blocked | `PdfCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| photocraft | Pass | Fail (`photo.resize`) | Blocked | `PhotoCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| soundcraft | Pass | Fail (`sound.export`) | Blocked | `SoundCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| texturecraft | Pass | Fail (`texture.generate`) | Blocked | `TextureCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |
| vectorcraft | Pass | Fail (`vector.export`) | Blocked | `VectorCraft requires a Linux sandbox. Bubblewrap probe: sanaa-lockdown: mount_setattr: Operation not permitted` |

## 5 Whys for the writable staging failure

1. Why was there no output? The Studio job returned `failed` with `code: unavailable` and an empty `resultAssetIds` array. The corresponding refusal appears in the table.
2. Why did Studio classify it as unavailable? `apps/server/src/adapters/craft/confined.ts:48-61` translates a sandbox launch failure. `apps/server/src/adapters/craft/linux-probe.ts:82-84` recognizes `sanaa-lockdown:` on stderr and preserves its text.
3. Why did the launcher abort? The recursive `mount_setattr(AT_FDCWD, path, AT_RECURSIVE, …)` call returned `EPERM`. `apps/server/src/adapters/craft/lockdown.c:27-36` prints that syscall and errno and exits with status 125. The launcher loops over writable paths before dropping privileges and executing the engine at lines 132–136.
4. Why did installation succeed while jobs failed? The install-time version check passes an empty writable scope in `apps/server/src/adapters/engines/installer.ts:147-155`. Job confinement binds writable staging paths and gives them to the launcher as arguments in `apps/server/src/adapters/craft/linux-probe.ts:21-29,66-79`. The basic confinement handshake returned `sanaa-probe-confined` in this Cloud shell. It exercises an empty writable scope.
5. Why does this block the Cloud result across engines? The Cloud execution context returned `EPERM` while the shared pre-exec launcher was applying `NOEXEC | NOSUID | NODEV` to writable mounts. The rejection happens before engine code runs, so this evidence identifies the failing host operation and leaves the precise kernel or outer policy rule unresolved.

Proposed follow-up. Run the scheduled suite on a Linux runner that supports recursive mount attributes on namespaced bind mounts under the existing confinement policy. Use a writable mount in any future readiness probe so this environment limitation is reported before a download. Keep W^X and the current mount restrictions in force.

## 5 Whys for the initial download refusal

1. Why did the first pass stop at download? The installer job returned `failed` in `downloading` with zero bytes and “The download did not finish. Check the internet connection and try again.”
2. Why was the error generic? `apps/server/src/adapters/engines/download.ts:78-83` maps rejected fetches to the offline refusal.
3. Why did fetch reject? A direct Node fetch to GitHub in this Cloud environment returned `TypeError EAI_AGAIN`.
4. Why did the route differ from the successful external request? The Cloud shell supplies HTTP proxy variables. The same Node fetch returned HTTP 200 with `NODE_USE_ENV_PROXY=1`.
5. Why was a Studio code change unnecessary? The missing process setting was specific to this Cloud invocation. Re-running the production installation with Node proxy support enabled passed that download boundary without changing URLs, the integrity check or the sandbox.

The Cloud shell initially resolved `pnpm` to 11.25.0, whose release-age gate rejected the newly published entries already pinned by this checkout. The repository-pinned 10.33.2 installed the frozen lockfile through Corepack with the Cloud proxy enabled. No package pins or lockfile contents changed.

## Reproduction

The manual and nightly workflow runs `apps/server/tests/craft-modules.e2e.test.ts` on Linux and macOS. It installs prerequisites and compiles the existing Linux launcher. The Cloud observations above came from direct Studio calls outside the Node test runner. The ordinary `pnpm test` globs select 104 files and 740 cases before and after the change, with the scheduled file excluded. The case count reconciles the 703 recorded in [the earlier gates report](gates-2026-12-19b.md) with 30 net added declarations under the same globs and seven extra iterations of the new Bubblewrap readiness table. The scheduled file adds 13 separate cases, for 753 across both suites.
