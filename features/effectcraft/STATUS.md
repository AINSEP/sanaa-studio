# EffectCraft module

EffectCraft is an optional engine for motion graphics and visual effects. Part 1 defines its catalog, installer metadata and tool inputs. Part 2 connects the pinned, unmodified CLI to Sanaa through the shared Craft harness, then adds the module page.

## Release verification

- Engine version **0.26.0**. On Linux x86-64, `effectcraft-cli --version` prints exactly `effectcraft-cli 0.26.0` followed by a newline.
- The Linux tarball and the macOS universal CLI zip matched their pinned byte counts and SHA-256 digests. The macOS zip contains one top folder, `effectcraft-cli-0.26.0-macos-universal`, with 245,116,442 bytes of files. The installer declaration offers macOS on arm64 and x64. The upstream Linux package serves as the catalog source.
- Both releases ship `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE`. EffectCraft is licensed under MIT or Apache-2.0, at the user's option. The notice also covers bundled third-party material. [Upstream release](https://github.com/storytold/effectcraft/releases/tag/v0.26.0)

## Headless MCP and typed tools

On Linux, `effectcraft-cli mcp` starts a headless JSON-RPC server over stdio by default. Its help lists `--automation-read-root` and `--automation-write-root`. The MCP handshake reported `EffectCraft (headless)`, version `0.26.0`. Calling `command_list` with full rows and schemas returned 766 commands, including commands disabled in the initial session. The catalog keeps the documented parameter text and uses the engine's `{}` schema description for rows without parameter text.

| Tool | Risk | Engine command and inputs |
| --- | --- | --- |
| `effect.list` | Read | `effect.list` takes an optional filter for the effect registry. |
| `effect.apply` | Write | `effect.apply` takes an effect ID or name and optional layer selectors. A Library video is the source. |
| `effect.export` | Write | `renderQueue.add` queues the composition with the chosen video format, resolution and audio settings. `renderQueue.render` renders it. The adapter supplies the output path inside staging. |
| `effect.run_command` | Write | Sends up to eight ordered `{command, params}` steps to `command_run` against a staged video, with an optional export format. EffectCraft validates command IDs and engine-specific parameters. |

A headless Linux smoke run imported a generated MP4 into a composition, looked up Gaussian Blur, applied it to the footage layer, and rendered an H.264 MP4. Fresh sessions also rendered HEVC, AV1, ProRes and WebM outputs on the same clip.

Command inputs use the PhotoCraft size and depth limits. The `text` key is exempt from path checks because the catalog documents it as literal layer content. Other strings, including names, receive path checks. Hidden characters are checked in literal text too. Part 2 can use the Craft harness's shared hygiene with this same exception.

## Open questions for part 2

- Qualify the macOS launch and the video decoders and renderers under the Craft sandbox, using confined read and write roots and a host-selected output path.
- Decide which new Library kinds should hold EffectCraft projects and rendered results. For video edits, probe and stage the source, then publish the result with provenance.
- Exercise the render queue through the adapter, including cancellation and partial failures. Preserve engine failure messages and codes and attach the incident ID to 5xx responses.
