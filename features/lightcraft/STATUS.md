# LightCraft module

LightCraft is the separately run, unmodified engine for photo development and export from the Sanaa Library. This part defines the module and its four tool inputs. The server adapter, tool registration and module page follow with the Craft harness and Library kinds. The module manifest has no Canvas inspector slot.

## Release qualification

- The pinned release is LightCraft 0.22.0. The Linux x86-64 archive and macOS universal CLI zip matched the byte counts and SHA-256 digests in the task and the publisher's `SHA256SUMS.txt`.
- On Linux, `lightcraft-cli --version` prints exactly `lightcraft-cli 0.22.0` followed by a newline. `lightcraft-cli mcp` serves headless JSON-RPC over stdio by default and accepts an explicit `--headless`. It rejects PhotoCraft's `--no-gpu`, `--automation-read-root` and `--automation-write-root` flags. The macOS archive was checked on Linux. Its CLI still needs a macOS run.
- `catalog/0.22.0.json` comes from `command_list` with empty arguments over the verified Linux CLI's headless MCP session. All 407 IDs, labels and parameter docs matched `lightcraft-cli commands --json` on the same build.
- The macOS zip has one `lightcraft-cli-0.22.0-macos-universal` folder with 302,684,831 unpacked bytes. Sanaa's artifact data offers it on both macOS architectures. The upstream Linux distribution was used for qualification. Linux and Windows installation are deferred.
- Both archives include `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE` and `OFL-*.txt` font licenses. The engine is MIT or Apache-2.0 at the user's option, with the Apache-2.0-only segmentation code and separately licensed material described in `NOTICE`. The two `NOTICE` files match. This work downloaded no model weights.

## Tool contracts

| Tool | Risk | LightCraft command | Input |
| --- | --- | --- | --- |
| `light.inspect` | Read | `photo.inspect` | A Library asset UUID. |
| `light.apply` | Write | `develop.set` | Source and job UUIDs and one or more of the basic light and color controls in `values`. The control IDs and limits were checked with `lightcraft-cli controls --json`. |
| `light.export` | Write | `app.export` | Source and job UUIDs, PNG, JPEG or WebP, and optional quality and long-edge size. The adapter supplies the path in its staging directory. |
| `light.run_command` | Write | The command in each step | Source and job UUIDs, up to eight ordered catalog steps, and an optional output format. Paths and links are refused in string parameters except for the explicit `text` field used by features such as watermarks. Hidden characters are still refused in text. |

On the Linux CLI, `photo.inspect` reported 3000 × 4000 for a 4000 × 3000 JPEG tagged EXIF orientation 6. In the same headless session, `develop.set` accepted exposure and saturation changes, and `app.export` wrote a 600 × 800 PNG with `longEdge: 800`.

## Open questions for part 2

- Qualify the macOS CLI inside the Craft sandbox. LightCraft has no automation-root flags, so staging and OS confinement must cover its reads, writes and external integrations. Confirm the render path has the required resource limits when a GPU is present.
- Confirm which raw sources and rendered formats the Library accepts, use EXIF-oriented dimensions for pixel limits, and check location metadata before filing an export.
- Replace the local stateless step checks with the shared Craft hygiene once it lands. Keep LightCraft's explicit `text` exception. Check the adapter's typed failures for preserved codes and messages, with incident IDs for 5xx responses.
