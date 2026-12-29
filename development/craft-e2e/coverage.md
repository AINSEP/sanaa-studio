# Which stress cases reach which Studio tools

**This is a reading of the case text, not a record of calls.** "Would need it" means that, in the author's judgment, doing what the case asks would use the tool. The assistant under test may take another route, and nothing here was run. Compare with the tool calls in a run's transcript before relying on any one line.

Tool ids were listed by reading the source: every `defineTool` call in `apps/server`, `features` and `packages`, with the ids built by the shared module factories expanded. Recheck this file when tools are added.

## Totals

| | Tools |
|---|---:|
| Studio tools | 343 |
| Would be needed by cases 01-33 | 110 |
| Added by cases 34-51 | 198 |
| Not reachable in this suite | 35 |

Not counted: the four tool-access tools that come from `@jini-ai/mcp` (`search_tools`, `describe_tool`, `execute_delegated_tool`, `execute_readonly_delegated_tool`). The assistant reaches Studio's tools through them, so every case uses them.

## Conditions some lines depend on

- Cases 18, 33 and 42-48 use the module editors, which need the headless Studio window (Playwright).
- Network access: the font catalogue (36), module downloads (49) and the connector catalogue (51).
- `project.caption.generate` can only write captions where on-device speech recognition exists; elsewhere it refuses. The fixtures hold no speech.
- `pdf.ocr` is reached only as a refusal (48): the integration has no recognition models.
- `modules.engine.cancel` (49) works only while the download is still running.
- A case that names several ways to do one job (for example `video.trim` and `film.trim`) reaches only the one the assistant picks.

## By area

### Studio itself (17)

| Tool | Cases that would need it |
|---|---|
| `activity.list` | 49 |
| `diagnostics.memory.get` | 49 |
| `fixture.inspect` | not reachable in this suite: registered by the development module only |
| `get_page_context` | 24, 33, 49 |
| `load_agent_plugin` | 24, 49 |
| `settings.desktop_updates.check` | not reachable in this suite: desktop app only |
| `settings.desktop_updates.get` | not reachable in this suite: desktop app only |
| `settings.desktop_updates.set` | not reachable in this suite: desktop app only |
| `settings.local_access.get` | 49 |
| `settings.local_access.set` | 49 |
| `studio.approvals.list` | 49 |
| `studio.context.set` | not reachable in this suite: the Studio page calls it itself on each route change |
| `studio.ids.new` | 01, 02, 04, 05, 06, 09, 11, 14, 15, 26, 28, 30, 34, 36, 37, 38, 40 |
| `studio.navigate` | 18, 33, 42, 43, 44, 45, 46, 47, 48, 49 |
| `studio.settings.get` | 49 |
| `studio.settings.set` | 49 |
| `studio.shell.navigate` | 49, 51 |

### Plugins, skills, secrets and connectors (16)

| Tool | Cases that would need it |
|---|---|
| `agent_plugins.install` | not reachable in this suite: installing needs a plugin ZIP and its checksum, which a chat turn cannot supply |
| `agent_plugins.list` | 51 |
| `agent_plugins.read_skill` | not reachable in this suite: no plugin is installed in a fresh Studio and none can be added here |
| `agent_plugins.remove` | not reachable in this suite: no plugin is installed in a fresh Studio and none can be added here |
| `agent_plugins.set_enabled` | not reachable in this suite: no plugin is installed in a fresh Studio and none can be added here |
| `connectors.check` | not reachable in this suite: needs a stored secret, and none can be created here |
| `connectors.search` | 51 |
| `secrets.add` | not reachable in this suite: waits for the owner to type a secret value on the Secrets page |
| `secrets.list` | 51 |
| `secrets.remove` | not reachable in this suite: needs a stored secret, and none can be created here |
| `secrets.replace` | not reachable in this suite: waits for the owner to type a secret value on the Secrets page |
| `skills.add` | 51 |
| `skills.list` | 51 |
| `skills.read` | 51 |
| `skills.remove` | 51 |
| `skills.set_enabled` | 51 |

### Modules (5)

| Tool | Cases that would need it |
|---|---|
| `modules.engine.cancel` | 49 |
| `modules.engine.install` | 24, 49 |
| `modules.engine.job.get` | 49 |
| `modules.install` | 49 |
| `modules.uninstall` | 49 |

### Chat (17)

| Tool | Cases that would need it |
|---|---|
| `chat.approval.respond` | not reachable in this suite: only the owner answers an approval card |
| `chat.attachment.read` | not reachable in this suite: the runner stages uploads and sends no chat attachments |
| `chat.attachment.save_to_library` | not reachable in this suite: the runner stages uploads and sends no chat attachments |
| `chat.conversation.create` | 50 |
| `chat.conversation.delete` | 50 |
| `chat.conversation.list` | 50 |
| `chat.conversation.rename` | 50 |
| `chat.conversation.seed` | 50 |
| `chat.conversation.settings.get` | 50 |
| `chat.conversation.settings.set` | 50 |
| `chat.folder.pick` | not reachable in this suite: opens a native folder dialog |
| `chat.folder.status` | 50 |
| `chat.history` | 50 |
| `chat.provider.select` | not reachable in this suite: would swap the assistant under test |
| `chat.providers` | 50 |
| `chat.send` | not reachable in this suite: would start or stop a second model turn, and the suite has one seat |
| `chat.stop` | not reachable in this suite: would start or stop a second model turn, and the suite has one seat |

### Library (19)

| Tool | Cases that would need it |
|---|---|
| `asset.get` | 10, 34 |
| `asset.import` | 01, 06, 07, 09, 10, 11, 18, 34 |
| `asset.look` | 01, 05, 14, 18, 22, 34 |
| `asset.move` | 34 |
| `asset.rename` | 10, 34 |
| `asset.restore` | 34 |
| `asset.trash` | 34, 35, 39 |
| `folder.create` | 34 |
| `folder.list` | 34 |
| `folder.move` | 34 |
| `folder.rename` | 34 |
| `library.counts` | 34 |
| `library.find` | 10, 22, 23, 34 |
| `library.list` | 10, 22, 23, 34 |
| `library.trash.list` | 34 |
| `media.cache.clear` | 34 |
| `media.cache.status` | 34 |
| `media.missing.list` | 35, 39 |
| `media.relink` | 35, 39 |

### Video (FFmpeg) (12)

| Tool | Cases that would need it |
|---|---|
| `media.ffmpeg.install` | not reachable in this suite: the machine running the suite already has FFmpeg |
| `media.ffmpeg.status` | 37 |
| `video.concat` | 21, 37, 43 |
| `video.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `video.job.get` | 06, 07, 37 |
| `video.jobs.list` | 37 |
| `video.poster` | 16, 18 |
| `video.probe` | 37 |
| `video.proxy.create` | 37 |
| `video.silence.detect` | 37 |
| `video.transcode` | 06, 07, 43 |
| `video.trim` | 06, 07, 43 |

### Brand and fonts (12)

| Tool | Cases that would need it |
|---|---|
| `brand.apply_to_canvas` | 36 |
| `brand.create` | 36 |
| `brand.delete` | 36 |
| `brand.get` | 36 |
| `brand.list` | 36 |
| `brand.set_active` | 36 |
| `brand.update` | 36 |
| `fonts.install` | 36 |
| `fonts.list` | 36 |
| `fonts.outline` | 36 |
| `fonts.remove` | 36 |
| `fonts.search` | 36 |

### Video projects (23)

| Tool | Cases that would need it |
|---|---|
| `project.caption.export` | 06, 09, 21, 38 |
| `project.caption.generate` | 39 |
| `project.caption.import` | 39 |
| `project.caption.status` | 39 |
| `project.caption.update` | 06, 07, 09, 21, 38 |
| `project.clip.add` | 06, 07, 09, 21, 38, 39 |
| `project.clip.delete` | 38 |
| `project.clip.link` | 39 |
| `project.clip.move` | 38 |
| `project.clip.split` | 38 |
| `project.clip.trim` | 39 |
| `project.create` | 06, 07, 09, 21, 38, 39 |
| `project.delete` | 38 |
| `project.export` | 38 |
| `project.get` | 06, 07, 09, 21, 38, 39 |
| `project.history.list` | 38 |
| `project.history.step` | 38 |
| `project.import` | 38 |
| `project.list` | 38 |
| `project.media.links` | 38, 39 |
| `project.render` | 06, 07, 09, 21, 38, 39 |
| `project.track.add` | 38 |
| `project.track.remove` | 38 |

### Canvas (46)

| Tool | Cases that would need it |
|---|---|
| `canvas.artboard.add` | 41 |
| `canvas.artboard.delete` | 41 |
| `canvas.artboard.preview` | 01, 02, 05, 13, 14, 15, 16, 22, 34, 35, 36, 40, 41 |
| `canvas.artboard.resize_copy` | 01, 16, 22, 41 |
| `canvas.clipboard.get` | 40 |
| `canvas.document.create` | 01, 02, 05, 13, 14, 15, 16, 22, 34, 35, 36, 40, 41 |
| `canvas.document.list` | 22, 35 |
| `canvas.engine.list` | 41 |
| `canvas.engine.set` | 41 |
| `canvas.export.png` | 01, 02, 05, 13, 14, 15, 16, 22, 34, 35, 36, 40, 41 |
| `canvas.export.svg` | 05, 41 |
| `canvas.history.batch` | 40 |
| `canvas.history.list` | 40 |
| `canvas.history.redo` | 40 |
| `canvas.history.undo` | 02, 22, 40 |
| `canvas.hit_test` | 40 |
| `canvas.ink.edit` | 40 |
| `canvas.interaction.get` | 40 |
| `canvas.interaction.marquee` | 40 |
| `canvas.interaction.select_all` | 40 |
| `canvas.interaction.set` | 40 |
| `canvas.layer.add` | 01, 02, 05, 13, 14, 15, 16, 22, 34, 35, 36, 40, 41 |
| `canvas.layer.find` | 40 |
| `canvas.layer.flags` | 40 |
| `canvas.layer.order` | 41 |
| `canvas.layer.resize_rules.set` | 41 |
| `canvas.layer.set_font` | 36 |
| `canvas.layer.style` | 01, 02, 22, 36, 40 |
| `canvas.layer.text` | 40 |
| `canvas.layer.transform` | 22, 40 |
| `canvas.layers.arrange` | 40 |
| `canvas.layers.copy` | 40 |
| `canvas.layers.delete` | 40 |
| `canvas.layers.duplicate` | 40 |
| `canvas.layers.list` | 01, 02, 05, 13, 14, 15, 16, 22, 34, 35, 36, 40, 41 |
| `canvas.layers.nudge` | 40 |
| `canvas.layers.paste` | 40 |
| `canvas.layers.pose` | 40 |
| `canvas.media.links` | 35 |
| `canvas.media.relink` | 35 |
| `canvas.path.intersect` | 41 |
| `canvas.path.subtract` | 41 |
| `canvas.path.union` | 41 |
| `canvas.shortcuts.list` | 40 |
| `canvas.state.get` | 01, 02, 05, 13, 14, 15, 16, 22, 34, 35, 36, 40, 41 |
| `canvas.svg.import` | 41 |

### AniCraft (8)

| Tool | Cases that would need it |
|---|---|
| `anim.create` | 30, 31 |
| `anim.describe_command` | 30, 31 |
| `anim.export` | 30, 31 |
| `anim.inspect` | 30, 31 |
| `anim.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `anim.job.get` | 30, 31 |
| `anim.list_commands` | 30, 31 |
| `anim.run_command` | 30, 31 |

### DeckCraft (14)

| Tool | Cases that would need it |
|---|---|
| `deck.add_picture` | 19 |
| `deck.add_slide` | 19 |
| `deck.describe_command` | 45 |
| `deck.document.edit` | 45 |
| `deck.document.look` | 45 |
| `deck.document.open` | 45 |
| `deck.document.revert` | 45 |
| `deck.document.save` | 45 |
| `deck.export` | 11, 12, 13, 19, 45 |
| `deck.inspect` | 11, 12, 13, 19, 45 |
| `deck.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `deck.job.get` | 11, 12, 13, 19, 45 |
| `deck.list_commands` | 45 |
| `deck.run_command` | 45 |

### DesignCraft (14)

| Tool | Cases that would need it |
|---|---|
| `design.convert` | 46 |
| `design.create` | 26 |
| `design.describe_command` | 26, 27 |
| `design.document.edit` | 46 |
| `design.document.look` | 46 |
| `design.document.open` | 46 |
| `design.document.revert` | 46 |
| `design.document.save` | 46 |
| `design.export` | 26, 27 |
| `design.inspect` | 26, 27 |
| `design.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `design.job.get` | 26, 27 |
| `design.list_commands` | 26, 27 |
| `design.run_command` | 26, 27 |

### EffectCraft (13)

| Tool | Cases that would need it |
|---|---|
| `effect.apply` | 08, 43 |
| `effect.describe_command` | 08, 43 |
| `effect.document.edit` | 43 |
| `effect.document.look` | 43 |
| `effect.document.open` | 43 |
| `effect.document.revert` | 43 |
| `effect.document.save` | 43 |
| `effect.export` | 08, 43 |
| `effect.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `effect.job.get` | 08, 43 |
| `effect.list` | 43 |
| `effect.list_commands` | 08, 43 |
| `effect.run_command` | 43 |

### FigCraft (13)

| Tool | Cases that would need it |
|---|---|
| `fig.convert` | 29, 46 |
| `fig.describe_command` | 28, 29 |
| `fig.document.edit` | 46 |
| `fig.document.look` | 46 |
| `fig.document.open` | 46 |
| `fig.document.revert` | 46 |
| `fig.document.save` | 46 |
| `fig.export` | 28, 29 |
| `fig.inspect` | 28, 29 |
| `fig.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `fig.job.get` | 28, 29 |
| `fig.list_commands` | 28, 29 |
| `fig.run_command` | 28, 29 |

### FilmCraft (15)

| Tool | Cases that would need it |
|---|---|
| `film.concat` | 43 |
| `film.describe_command` | 43 |
| `film.document.edit` | 43 |
| `film.document.look` | 43 |
| `film.document.open` | 43 |
| `film.document.revert` | 43 |
| `film.document.save` | 43 |
| `film.export` | 06, 08, 21, 43 |
| `film.inspect` | 43 |
| `film.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `film.job.get` | 06, 08, 21, 43 |
| `film.list_commands` | 43 |
| `film.run_command` | 43 |
| `film.transcode` | 43 |
| `film.trim` | 06, 08, 21, 43 |

### LightCraft (13)

| Tool | Cases that would need it |
|---|---|
| `light.apply` | 03, 17, 42 |
| `light.describe_command` | 42 |
| `light.document.edit` | 42 |
| `light.document.look` | 42 |
| `light.document.open` | 42 |
| `light.document.revert` | 42 |
| `light.document.save` | 42 |
| `light.export` | 03, 17, 42 |
| `light.inspect` | 42 |
| `light.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `light.job.get` | 03, 17, 42 |
| `light.list_commands` | 42 |
| `light.run_command` | 42 |

### MaterialCraft (13)

| Tool | Cases that would need it |
|---|---|
| `material.describe_command` | 47 |
| `material.document.edit` | 47 |
| `material.document.look` | 47 |
| `material.document.open` | 47 |
| `material.document.revert` | 47 |
| `material.document.save` | 47 |
| `material.export` | 15, 47 |
| `material.generate` | 15, 47 |
| `material.inspect` | 47 |
| `material.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `material.job.get` | 15, 47 |
| `material.list_commands` | 47 |
| `material.run_command` | 47 |

### PdfCraft (18)

| Tool | Cases that would need it |
|---|---|
| `pdf.compress` | 11 |
| `pdf.describe_command` | 32 |
| `pdf.document.edit` | 48 |
| `pdf.document.look` | 48 |
| `pdf.document.open` | 48 |
| `pdf.document.revert` | 48 |
| `pdf.document.save` | 48 |
| `pdf.export` | 11, 13, 20, 48 |
| `pdf.from_images` | 05, 11, 20, 48 |
| `pdf.inspect` | 05, 11, 20, 48 |
| `pdf.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `pdf.job.get` | 05, 11, 20, 48 |
| `pdf.list_commands` | 32 |
| `pdf.look` | 05, 11, 20, 48 |
| `pdf.merge` | 12, 48 |
| `pdf.ocr` | 48 |
| `pdf.run_command` | 32 |
| `pdf.split` | 12, 48 |

### PhotoCraft (15)

| Tool | Cases that would need it |
|---|---|
| `photo.adjust` | 01, 02, 17, 18, 19, 20 |
| `photo.crop` | 01, 02, 17, 18, 19, 20 |
| `photo.describe_command` | 42 |
| `photo.document.edit` | 18, 42 |
| `photo.document.look` | 18, 42 |
| `photo.document.open` | 18, 42 |
| `photo.document.revert` | 42 |
| `photo.document.save` | 18, 42 |
| `photo.export` | 01, 02, 17, 18, 19, 20 |
| `photo.inspect` | 42 |
| `photo.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `photo.job.get` | 01, 02, 17, 18, 19, 20 |
| `photo.list_commands` | 42 |
| `photo.resize` | 01, 02, 17, 18, 19, 20 |
| `photo.run_command` | 42 |

### SoundCraft (14)

| Tool | Cases that would need it |
|---|---|
| `sound.describe_command` | 44 |
| `sound.document.edit` | 44 |
| `sound.document.look` | 44 |
| `sound.document.open` | 44 |
| `sound.document.revert` | 44 |
| `sound.document.save` | 44 |
| `sound.export` | 09, 10, 21, 22, 44 |
| `sound.inspect` | 44 |
| `sound.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `sound.job.get` | 09, 10, 21, 22, 44 |
| `sound.list_commands` | 44 |
| `sound.mix` | 09, 22 |
| `sound.run_command` | 44 |
| `sound.trim` | 09, 10, 21, 22, 44 |

### TextureCraft (13)

| Tool | Cases that would need it |
|---|---|
| `texture.describe_command` | 47 |
| `texture.document.edit` | 47 |
| `texture.document.look` | 47 |
| `texture.document.open` | 47 |
| `texture.document.revert` | 47 |
| `texture.document.save` | 47 |
| `texture.export` | 14, 47 |
| `texture.generate` | 14, 47 |
| `texture.inspect` | 47 |
| `texture.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `texture.job.get` | 14, 47 |
| `texture.list_commands` | 47 |
| `texture.run_command` | 47 |

### VectorCraft (13)

| Tool | Cases that would need it |
|---|---|
| `vector.convert` | 46 |
| `vector.describe_command` | 04, 05 |
| `vector.document.edit` | 33, 46 |
| `vector.document.look` | 33, 46 |
| `vector.document.open` | 33, 46 |
| `vector.document.revert` | 46 |
| `vector.document.save` | 33, 46 |
| `vector.export` | 04, 05 |
| `vector.inspect` | 46 |
| `vector.job.cancel` | not reachable in this suite: needs a job still running when the user asks to stop; fixture jobs finish in seconds |
| `vector.job.get` | 04, 05 |
| `vector.list_commands` | 04, 05 |
| `vector.run_command` | 04, 05 |

## Gaps between the interface and the tools

Noticed while reading, not searched for exhaustively.

- **SVG file into Canvas.** Canvas has an SVG picker and file drop. `canvas.svg.import` takes SVG markup as text, and no tool reads the markup of a Library SVG, so the assistant cannot bring an SVG file in as editable shapes unless the markup is pasted into the chat. Case 41 pastes it for this reason.
- **Saving a file to the computer.** The interface offers download links for Library files and results. No tool writes a Library file to a folder on the computer.
