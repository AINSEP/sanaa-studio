# DeckCraft module

DeckCraft inspects Library presentations, adds slides and pictures and exports PDFs. The Studio page lets the owner pick a presentation, inspect it, add a slide, export a PDF, follow the job and download the result. Agents can use `deck.inspect`, `deck.add_slide`, `deck.add_picture`, `deck.export` and `deck.run_command` and search the pinned catalog with `deck.list_commands` and `deck.describe_command`. Agents can edit and cancel jobs directly.

## Engine and installation

- Sanaa uses the [unmodified DeckCraft 0.20.0 release](https://github.com/storytold/deckcraft/releases/tag/v0.20.0). Modules offers the verified universal ZIP on macOS arm64 and x64, with its download size, confirmation, progress, Cancel, Remove, and MIT, Apache-2.0 and bundled font notices. Linux and Windows show unavailable.
- Sanaa looks in `<data>/engines/deckcraft/0.20.0/deckcraft-cli` or at the absolute path in `SANAA_DECKCRAFT_PATH`. A bad override prevents fallback. The version check requires `deckcraft-cli 0.20.0` and the MCP handshake requires `deckcraft` at that version.
- Native `.deckcraft` uses the Library's existing Craft project kind. PowerPoint `.pptx` and PDF use the document kind. PPTX recognition reads bounded ZIP directory entries without extracting them. An edit keeps the source presentation format and PDF export accepts the typed print options. Each write files a new Library item with its source ID, operation, normalized parameters, and engine ID and version.

## Sandbox

- Both the installer and adapter use the shared `staging-only` policy. With a managed install, file reads cover the resolved engine install folder and one job's staging folder. With an override, the profile grants the executable itself and that job's staging folder. The version check has no job directory. The profile also permits the shared macOS runtime paths for frameworks, dyld, fonts, color profiles, ICU, locales, time zones and standard devices, plus parent-directory metadata. The original Library file stays outside the sandbox.
- Edits write to staging's `out/` and `home/`. Read-only sessions write only to `home/`, and version checks have no writable folder. Staging's `in/` is read-only to the engine. Network access and launching other programs are denied.
- Every launch uses the shared macOS sandbox, memory watch, disk budget and timeout. An unavailable sandbox prevents activation. Sessions have a 180-second limit and MCP requests have a 60-second limit. Cancellation stops the process group before job staging is removed.
- The shared Craft input checks cover size, depth, hidden characters, numbers and path-like strings before engine launch. The documented `text`, `title` and `body` keys accept literal presentation copy. The host chooses file paths, and the engine's automation roots also constrain its file commands.

## Verification and open questions

Fake executable tests cover direct agent calls, rejected paths, sandbox scope, missing programs and sandboxes, version mismatch, native and PowerPoint Library filing, inspection, PDF export and typed 503 and 422 failures. The pinned engine was left unrun. macOS qualification still needs to cover font discovery, PDF layout and round-trip fidelity under the profile. Additional Library assets for commands such as insert picture, and support for other PowerPoint container types, remain open.
