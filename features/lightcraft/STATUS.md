# LightCraft module

**Pinned release: 0.23.0** (2026-12-22, from 0.22.0). Both downloads match the published `SHA256SUMS.txt`. On Linux x86-64 the engine installs, starts in the sandbox and passes its case in `apps/server/tests/craft-modules.e2e.test.ts`; the command catalog was read again from it: 27 commands added, none removed. Notes below that name 0.22.0 were made with that release. The macOS program has not been run at 0.23.0.

LightCraft 0.22.0 develops and exports Library images as an optional module. Its Studio page under **Develop photos** applies exposure, contrast and saturation. Each successful edit files a new PNG, JPEG or WebP with the source asset ID, operation, normalized parameters and pinned engine version. The Library applies its image privacy settings on filing.

## Installation and commands

- The Modules tab offers the pinned macOS universal release with download size, confirmation, progress, cancellation, Remove and license notices. The installer checks the committed length and SHA-256 before unpacking. Linux and Windows show that the engine is unavailable through Sanaa.
- Sanaa discovers `engines/lightcraft/0.23.0/lightcraft-cli` under its data folder. An absolute `SANAA_LIGHTCRAFT_PATH` overrides that path. A custom path grants read access to the resolved executable. An invalid override makes the engine unavailable. Discovery never looks on `PATH`.
- `light.inspect` reports oriented dimensions. `light.apply` renders typed develop controls to PNG. `light.export` renders PNG, JPEG or WebP with the requested size and quality options. `light.run_command` runs up to eight ordered catalog steps and exports the staged photo. `light.list_commands` browses the pinned catalog and `light.describe_command` returns parameter documentation. `light.job.get` and `light.job.cancel` watch and stop work.
- Sources use the Library's PNG, JPEG and WebP formats. Catalog parameters use the Craft path, link, character and size checks. The exact `text` key is literal text and still goes through character validation. A refused command input stops before engine launch.

## Sandbox

- Version checks, including the one after download, and headless sessions require the shared Craft macOS Seatbelt policy. Each launch can read the managed install folder or custom executable. The engine also reads one job's staging folder for commands. The host copies the Library asset into `in/`. Edits can write to `out/` and `home/`. Inspections can write to `home/`. Version checks have no writable folder.
- This release's headless mode has no automation-root flags. Seatbelt enforces the file scope.
- The policy allows the macOS system runtime files required for launch and rendering, including frameworks, dynamic libraries and caches, fonts, color profiles, ICU, locale and time-zone data. It also allows specific device reads and parent metadata needed to resolve allowed paths. Writes outside the folders above are limited to `/dev/null`, `/dev/zero` and `/dev/dtracehelper`. Network access and execution of other programs are denied. Craft applies time, process-tree memory and disk limits and limits active inspections to two.

## Open questions

Fake-engine tests cover direct agent calls, staging scope and typed incidents. The pinned Mac binary was left unrun. Compatibility of this profile with LightCraft's macOS renderer and GPU remains to be verified. Linux and Windows need a supported build and an OS sandbox before Sanaa can offer installation.
