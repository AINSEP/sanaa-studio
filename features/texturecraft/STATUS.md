# TextureCraft module

TextureCraft is an optional Sanaa module for 3D texture painting. This part defines the module manifest, the tool inputs, the release artifact and the engine command catalog. Part 2 supplies the Craft adapter, tool execution and module page after the shared harness and Library kinds land.

## Pinned engine

- Version 0.7.3. The verified Linux x86_64 build prints exactly `texturecraft-cli 0.7.3 (ba45386 2026-12-10)` for `--version`. The macOS CLI still needs a runtime check.
- The Linux CLI supports headless MCP over stdio. Run `texturecraft-cli mcp --headless --read-root <in> --write-root <out> --no-prefs --gpu-raytracing false`. The root flags also accept the `--automation-read-root` and `--automation-write-root` spellings. The CLI has no `--no-gpu` flag. The `--gpu-raytracing false` flag disables GPU ray casting.
- The Linux archive matched its 71,245,679-byte size and SHA-256 in the task and the release's `SHA256SUMS.txt` before extraction. MCP identified itself as `texturecraft` 0.7.3. An unfiltered `command_list` returned all 251 rows in the committed catalog, including commands the engine lists but refuses in automation.
- The macOS universal CLI ZIP matched its 28,866,820-byte size and SHA-256. Its single top folder is `texturecraft-cli-0.7.3-macos-universal` and its files total 76,113,029 bytes uncompressed. Sanaa's artifact points to this ZIP for both Mac architectures. The upstream Linux build was used to qualify the catalog. Sanaa's artifact offers neither Linux nor Windows.
- TextureCraft is licensed MIT or Apache-2.0 at the user's option. Both inspected releases ship `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md`, and the SIL Open Font License texts `OFL-inter.txt`, `OFL-biz-ud-pgothic.txt` and `OFL-noto-sans-cjk-sc.txt`. [Upstream v0.7.3 release](https://github.com/storytold/texturecraft/releases/tag/v0.7.3)

## Inputs

| Tool | Risk | Engine operation |
| --- | --- | --- |
| `texture.inspect` | read | `project.inspect` has no engine parameters. The caller gives a Library asset ID. |
| `texture.generate` | write | `project.new` accepts a built-in mesh, power-of-two resolution, name, UV tiles flag and template name. |
| `texture.export` | write | `file.exportTextures` provides the catalog parameters. On MCP, `textures_export` performs the write inside the configured root. The caller supplies raster options and Sanaa supplies the directory. |
| `texture.run_command` | write | Ordered catalog steps with JSON parameters. The contract limits byte size, depth, hidden characters, paths and numeric sizes. The engine validates each command and its parameters. |

A sequential smoke test in the Linux MCP session created a plane at 128 × 128, inspected it, added a fill layer and exported PNG, JPEG and WebP texture maps. Direct `command_run` on `file.exportTextures` returned the expected automation refusal and directed callers to `textures_export`. The latter accepts one set index or `all`, and the input contract uses that subset.

The free-text exception covers `text` because `resource.text` rasterizes it as characters. Hidden characters are still refused there. Names can identify resources and presets, so they retain path checks. This input hygiene complements the future OS sandbox.

## Open questions for part 2

- Qualify the macOS binary's version output, headless MCP and sandbox profile on both supported Mac architectures. Use the guarded MCP file operations and review which catalog commands the engine refuses under automation.
- Confirm how generated TextureCraft projects and their raster outputs map onto the new Library kinds. Verify that image probes use EXIF-oriented dimensions before applying limits.
- Use the shared Craft hygiene when it lands, keeping TextureCraft's narrow text exception. Verify that engine failures preserve their message and code and that an incident ID accompanies 5xx failures.
