# PhotoCraft module

An optional module that edits Library images with the PhotoCraft engine. It adds typed `photo.*` tools and an Adjust panel in Canvas's inspector. Every edit saves a new Library image with provenance (source asset, operation, normalized parameters, engine ID and version). The original is never modified.

## State (M3)

- The tools, job runner, Adjust panel and approvals all work end to end against the fake engine in `testing/`. The fake writes a small valid PNG at the requested size.
- The production catalog lists PhotoCraft without an engine adapter. Adding it reports that it is unavailable and registers nothing. Tests inject the fake engine.
- Sanaa code does not start PhotoCraft yet. The native adapter is M4.
- The AI reaches PhotoCraft only through Sanaa's `photo.*` tools, never through PhotoCraft's own MCP server.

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

## M4 TODO

- Implement the `PhotoEngine` port in `src/ports.ts` as a native adapter. It takes no paths or flags from callers, starts no shell and stops when its signal aborts.
- Pass the PhotoCraft engine ID and version through `status()` so provenance records the real engine.
- Copy the source into staging with an extension that matches its MIME type, and write `jpeg` output as `jpg`.
- Generalize the server's process runner, which is FFmpeg-specific today.
- Confirm each allow-listed command ID and its parameter ranges against the pinned PhotoCraft release.
- Progress may be unknown: report `null`, and the panel shows an indeterminate bar.
- Module database tables are still deferred.

## Credits

PhotoCraft is open source under the MIT and Apache-2.0 licenses. Sanaa uses it as an unmodified, separately installed program.
