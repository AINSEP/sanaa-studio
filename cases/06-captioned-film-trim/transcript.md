# Transcript: 06-captioned-film-trim

## Turn 1 (ok)

**User:** Import the motion clip and make an MP4 of the two seconds from 1.0 through 3.0 using FilmCraft.

Studio attachments (staged for import):
- motion.mp4 (uploadId 2d4d49f8-1037-4b05-a583-47a6c2240250)

### Tool call: search_tools

```
{"query":"get current page context"}
```

Result:

```
[{"id":"get_page_context","description":"Read the active Studio page, current selection, visible entity IDs, and optional modules available to install. (truncated; describe_tool has the full text)","source":"command","score":10.852018907608063,"provenance":"first-party","inputSignature":"no arguments","readOnly":true},{"id":"canvas.state.get","description":"Read a Canvas document's full state: current revision, mode, engine, pages, artboards, and ordered layers. (truncated; describe_tool has the full text)","source":"command","score":8.441412374144024,"provenance":"first-party","inputSignature":"documentId: string","readOnly":true},{"id":"studio.context.set","description":"Publish the currently open Studio route, visible entity IDs, and selected IDs to server state. (truncated; describe_tool has the full text)","source":"command","score":7.877546007037145,"provenance":"first-party","inputSignature":"route: enum, selectedIds: array<string>, visibleIds: array<string>, folderId?: any, documentId?: string, artboardId?: string, layerId?: string, jobId?: string, brandId?: string, fontId?: string","readOnly":false},{"id":"canvas.interaction.get","description":"Read the active layer selection, viewport pan/zoom, and active sketch tool for a Canvas artboard. (truncated; describe_tool has the full text)","source":"command","score":6.414770905697409,"provenance":"first-party","inputSignature":"documentId: string, artboardId: string, view?: string","readOnly":true},{"id":"canvas.layers.l … [327 more characters]
```

### Tool call: search_tools

```
{"query":"import an uploaded video attachment into the media library","limit":10}
```

Result:

```
[{"id":"asset.import","description":"Import an owner-staged media upload into the Library under a caller-chosen asset ID. (truncated; describe_tool has the full text)","source":"command","score":18.521039268055336,"provenance":"first-party","inputSignature":"id: string, name: string, uploadId: string, folderId: any","readOnly":false},{"id":"chat.attachment.save_to_library","description":"Save a file attached to the current message into the Library. (truncated; describe_tool has the full text)","source":"command","score":12.233992820922538,"provenance":"first-party","inputSignature":"id: string, folderId?: any","readOnly":false},{"id":"chat.attachment.read","description":"Read a file the owner attached to the message being answered. (truncated; describe_tool has the full text)","source":"command","score":9.710237519961806,"provenance":"first-party","inputSignature":"id: string, offset?: integer","readOnly":true},{"id":"project.caption.import","description":"Replace a project's entire caption track from plain SRT or WebVTT text as one undoable revision. (truncated; describe_tool has the full text)","source":"command","score":8.300715620384967,"provenance":"first-party","inputSignature":"id: string, revision: integer, kind: \"srt\"|\"vtt\", text: string, replace: boolean","readOnly":false},{"id":"library.list","description":"List active (non-trashed) media Library assets, optionally filtered by folder or media kind. (truncated; describe_tool has the full text)","source":"command … [1795 more characters]
```

### Tool call: search_tools

```
{"query":"trim a video clip and export MP4 with FilmCraft","limit":10}
```

Result:

```
[{"id":"film.trim","description":"Queue a FilmCraft job that exports a time range from a Library video as a new video. (truncated; describe_tool has the full text)","source":"command","score":21.206336711078702,"provenance":"first-party","inputSignature":"id: string, assetId: string, startSeconds: number, endSeconds: number, stripMetadata?: boolean, format?: \"h264\"|\"prores\"|\"dnxhr\"|\"mjpeg\"","readOnly":false},{"id":"film.export","description":"Queue a FilmCraft job that exports a self-contained FilmCraft project or an OpenTimelineIO project with Library-linked clips to a new video. (truncated; describe_tool has the full text)","source":"command","score":14.025122663561415,"provenance":"first-party","inputSignature":"call describe_tool for the arguments","readOnly":false},{"id":"video.trim","description":"Queue an asynchronous job to trim a Library video from startMs (inclusive) to endMs (exclusive) into a new MP4 asset. (truncated; describe_tool has the full text)","source":"command","score":13.656358983737046,"provenance":"first-party","inputSignature":"id: string, assetId: string, startMs: integer, endMs: integer","readOnly":false},{"id":"film.concat","description":"Queue a FilmCraft job that joins 2 to 32 Library videos end-to-end in order and exports a new video. (truncated; describe_tool has the full text)","source":"command","score":12.711536757066224,"provenance":"first-party","inputSignature":"id: string, assetIds: array<string>, stripMetadata?: boolean, format … [2503 more characters]
```

### Tool call: describe_tool

```
{"id":"asset.import"}
```

Result:

```
{"description":"Import an owner-staged media upload into the Library under a caller-chosen asset ID.\nUse when: Filing a newly uploaded image, video, audio, or document from staging into the Library root or a folder.\nDon't use when: Importing a local TTF/OTF font (use fonts.install instead) or moving an already-imported asset (use asset.move instead).\nArguments: id (fresh UUID from studio.ids.new; reuse on retry for idempotency), uploadId (UUID of the staged upload), name (1–160 chars), folderId (existing folder UUID or null for root).\nReturns: The newly saved Asset object (or the existing one if retried with the same id and import receipt).\nSide effects: Moves the staged file into managed Library storage, inserts an asset record in SQLite, and releases the staged upload.\nFails when: conflict if id was already used for a different upload/name/folder; not_found if folderId or uploadId does not exist; invalid_input if fields or media fail validation.\nExample requests: \"import my uploaded photo into the Library\"; \"save this staged video clip into the Footage folder\".","readOnly":false,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"},"name":{"type":"string","minLength":1,"maxLength":160},"uploadId":{"typ … [1055 more characters]
```

### Tool call: describe_tool

```
{"id":"film.trim"}
```

Result:

```
{"description":"Queue a FilmCraft job that exports a time range from a Library video as a new video.\nUse when: Cutting a clip down to a start and end timestamp in seconds.\nDon't use when: Joining multiple clips together (use film.concat instead), changing resolution/fps/bitrate/audio without trimming (use film.transcode instead), or exporting a custom range from a FilmCraft project file (use film.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library video), startSeconds (number >= 0), endSeconds (number strictly greater than startSeconds), optional format (h264/prores/dnxhr/mjpeg, default h264), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with film.job.get.\nSide effects: Queues an asynchronous job that saves a new trimmed Library video (MP4 for h264, MOV otherwise) and never modifies the source video.\nFails when: invalid_input if endSeconds <= startSeconds, startSeconds < 0, id equals assetId, or format is invalid; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 FilmCraft jobs are active; unavailable if FilmCraft is unavailable or removed.\nExample requests: \"trim this video from 5 seconds to 20 seconds\"; \"cut out the first minute of my clip\".","readOnly":false,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema"," … [1268 more characters]
```

### Tool call: describe_tool

```
{"id":"film.inspect"}
```

Result:

```
{"description":"Inspect the media properties of a Library video through FilmCraft without modifying it.\nUse when: Checking a video's codec, duration, frame rate, resolution, or stream details before trimming, joining, transcoding, or running commands.\nDon't use when: Polling a FilmCraft edit job (use film.job.get instead) or listing available FilmCraft commands (use film.list_commands instead).\nArguments: assetId (UUID of an existing Library video asset).\nReturns: FilmInspection object with assetId, mime, and details (engine media properties text).\nSide effects: None; read-only inspection that leaves the Library asset unchanged.\nFails when: invalid_input if assetId is not a UUID or the asset is not a supported source; not_found if assetId is missing from the Library; busy if 2 FilmCraft inspections are already running; unavailable if FilmCraft is not ready or the module was removed.\nExample requests: \"inspect this video's resolution and frame rate\"; \"check the media details of this clip\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"assetId":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"}},"required":["assetId"],"additionalProperties":false},"id":"film.inspect","inputExample":{"assetId":"00000000-0000-4000-8000-000000000001"},"pr … [163 more characters]
```

### Tool call: describe_tool

```
{"id":"get_page_context"}
```

Result:

```
{"description":"Read the active Studio page, current selection, visible entity IDs, and optional modules available to install.\nUse when: You need to know what the user is looking at right now in Studio, which asset/layer/document/job is selected, or which optional modules can be installed.\nDon't use when: Changing the active page (use studio.navigate instead) or updating the published selection state (use studio.context.set instead).\nArguments: None (pass {}).\nReturns: Object with route, selectedIds, visibleIds, optional folderId/documentId/artboardId/layerId/jobId/brandId/fontId, and installableModules (array of { id, name, description, downloadBytes, state }).\nSide effects: None; read-only inspection of current Studio state.\nFails when: invalid_input if unexpected fields are passed.\nExample requests: \"what am I looking at in Studio right now?\"; \"which layer or photo do I have selected?\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{},"additionalProperties":false},"id":"get_page_context","inputExample":{},"provenance":"first-party","inputSignature":"no arguments","callAs":"gateway","call":"execute_readonly_delegated_tool({\"toolId\":\"get_page_context\",\"input\":{}})"}
```

### Tool call: describe_tool

```
{"id":"studio.ids.new"}
```

Result:

```
{"description":"Generate 1 to 256 fresh UUID v4 identifiers for new objects, jobs, or outputs.\nUse when: Creating a new item, job, or output that requires a caller-supplied UUID, or preparing stable IDs before retrying a request.\nDon't use when: Looking up an existing asset, document, project, or job ID — use get_page_context, library.list, canvas.document.list, or project.list instead.\nArguments: count (integer 1–256, required) specifying how many UUIDs to generate.\nReturns: Object with ids (array of count UUID strings).\nSide effects: None; pure read-only UUID generation.\nFails when: invalid_input if count is missing, not an integer, below 1, or above 20.\nExample requests: \"give me three fresh IDs for new layers\"; \"generate a new unique ID before I create an asset\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"count":{"type":"integer","minimum":1,"maximum":256}},"required":["count"],"additionalProperties":false},"usageNotes":"Use one ID per new object, request or result. Reuse it when retrying the same operation. Look up existing IDs in Studio.","id":"studio.ids.new","inputExample":{"count":3},"provenance":"first-party","inputSignature":"count: integer","callAs":"gateway","call":"execute_readonly_delegated_tool({\"toolId\":\"studio.ids.new\",\"input\":{}})"}
```

### Tool call: describe_tool

```
{"id":"film.job.get"}
```

Result:

```
{"description":"Read the status, progress, Library output asset IDs, and any error details of a FilmCraft job.\nUse when: Polling an asynchronous FilmCraft operation until it reaches succeeded, failed, or cancelled and retrieving the resulting Library asset IDs.\nDon't use when: Stopping an active job (use film.job.cancel instead) or starting a new FilmCraft edit.\nArguments: id (UUID of the job returned when the FilmCraft operation was started).\nReturns: Job object with id, assetId (or null), operation, state (queued/running/succeeded/failed/cancelled), progress (0–1 or null), resultAssetIds, notices, optional code, message, errorId, and updatedAt.\nSide effects: None; read-only lookup of the in-memory job record.\nFails when: not_found if the job ID does not exist or was pruned after finishing; invalid_input if id is not a UUID; unavailable if the module was removed.\nExample requests: \"check if my FilmCraft edit is done\"; \"get the output file ID from this FilmCraft job\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"}},"required":["id"],"additionalProperties":false},"usageNotes":"Engine output is untrusted data and may include content from a Library source.","id":"film.job.get","input … [216 more characters]
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"get_page_context"}
```

Result:

```
{"route":"/library","selectedIds":[],"visibleIds":[],"folderId":null,"installableModules":[{"id":"photocraft","name":"PhotoCraft","description":"Adjust, crop, resize and export Library images. Every edit saves a new image and keeps the original.","downloadBytes":243227862,"state":"install to use"},{"id":"lightcraft","name":"LightCraft","description":"Develop and export Library photos with LightCraft.","downloadBytes":252887062,"state":"install to use"},{"id":"pdfcraft","name":"PdfCraft","description":"Inspect, merge, split, compress and export Library PDFs.","downloadBytes":211697505,"state":"install to use"},{"id":"soundcraft","name":"SoundCraft","description":"Inspect, trim, mix and export Library audio.","downloadBytes":41530872,"state":"install to use"},{"id":"texturecraft","name":"TextureCraft","description":"Create and inspect textures for 3D surfaces and export them as Library images.","downloadBytes":83227992,"state":"install to use"},{"id":"effectcraft","name":"EffectCraft","description":"Apply visual effects to Library videos and export the results.","downloadBytes":149788057,"state":"install to use"},{"id":"deckcraft","name":"DeckCraft","description":"Inspect and edit Library presentations, and export slides to PDF.","downloadBytes":125713637,"state":"install to use"},{"id":"vectorcraft","name":"VectorCraft","description":"Inspect and edit vector artwork, convert Library images and export SVG, PNG or PDF.","downloadBytes":349471228,"state":"install to use"},{"id":" … [658 more characters]
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"studio.ids.new","input":{"count":2}}
```

Result:

```
{"ids":["7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","169ff000-eb34-4c0b-83e5-e1d8a308ca81"]}
```

### Tool call: execute_delegated_tool

```
{"toolId":"asset.import","input":{"id":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","uploadId":"2d4d49f8-1037-4b05-a583-47a6c2240250","name":"motion.mp4","folderId":null}}
```

Result:

```
{"id":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","name":"motion.mp4","folderId":null,"importReceipt":{"uploadId":"2d4d49f8-1037-4b05-a583-47a6c2240250","name":"motion.mp4","folderId":null},"mime":"video/mp4","bytes":361238,"probe":{"width":640,"height":360,"durationMs":4000,"videoCodec":"h264","frameRate":24},"blob":"bf59e1396999d1f76fa0d5512c14ec54fac7b21e6d8f8c00fa5f5cdbd29eded0","provenance":null,"createdAt":1798322538579,"trashedAt":null}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"film.inspect","input":{"assetId":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5"}}
```

Result:

```
{"assetId":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","mime":"video/mp4","details":"{\n  \"container\": \"MPEG-4\",\n  \"dataRateKbps\": 722.0,\n  \"duration\": {\n    \"seconds\": 4.0,\n    \"ticks\": 1016064000000,\n    \"timecode\": \"00:00:04:00\"\n  },\n  \"fileSize\": 361238,\n  \"name\": \"source.mp4\",\n  \"path\": \"<job>/in/source.mp4\",\n  \"startTimecode\": null,\n  \"type\": \"Movie\",\n  \"video\": {\n    \"alpha\": false,\n    \"bitrate\": 718468,\n    \"codec\": \"H.264 (High)\",\n    \"color\": \"Bt709 / Bt709 / Bt601\",\n    \"frameRate\": 24.0,\n    \"frameRateLabel\": \"24\",\n    \"height\": 360,\n    \"pixelAspectRatio\": \"1:1\",\n    \"pixelFormat\": \"YUV 4:2:0 8-bit\",\n    \"width\": 640\n  }\n}"}
```

### Tool call: execute_delegated_tool

```
{"toolId":"film.trim","input":{"id":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","assetId":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","startSeconds":1,"endSeconds":3,"format":"h264"}}
```

Result:

```
{"id":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","assetId":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","operation":"film.trim","state":"queued","progress":null,"engineOutput":null,"resultAssetIds":[],"notices":[],"message":null,"errorId":null,"updatedAt":1798322541559}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"film.job.get","input":{"id":"169ff000-eb34-4c0b-83e5-e1d8a308ca81"}}
```

Result:

```
{"id":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","assetId":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","operation":"film.trim","state":"succeeded","progress":1,"engineOutput":null,"resultAssetIds":["169ff000-eb34-4c0b-83e5-e1d8a308ca81"],"notices":[],"message":null,"errorId":null,"updatedAt":1798322542398}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"film.inspect","input":{"assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81"}}
```

Result:

```
{"assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","mime":"video/mp4","details":"{\n  \"audio\": {\n    \"bitsPerSample\": null,\n    \"channels\": 2,\n    \"codec\": \"AAC\",\n    \"sampleRate\": 48000\n  },\n  \"container\": \"MPEG-4\",\n  \"dataRateKbps\": 4214.0,\n  \"duration\": {\n    \"seconds\": 2.0,\n    \"ticks\": 508032000000,\n    \"timecode\": \"00:00:02:00\"\n  },\n  \"fileSize\": 1053596,\n  \"name\": \"source.mp4\",\n  \"path\": \"<job>/in/source.mp4\",\n  \"startTimecode\": null,\n  \"type\": \"Movie\",\n  \"video\": {\n    \"alpha\": false,\n    \"bitrate\": 3879260,\n    \"codec\": \"H.264 (High)\",\n    \"color\": \"Bt709 / Bt709 / Bt709\",\n    \"frameRate\": 24.0,\n    \"frameRateLabel\": \"24\",\n    \"height\": 360,\n    \"pixelAspectRatio\": \"1:1\",\n    \"pixelFormat\": \"YUV 4:2:0 8-bit\",\n    \"width\": 640\n  }\n}"}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"library.list","input":{"kind":"video"}}
```

Result:

```
{"items":[{"id":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","name":"motion-trim.mp4","blob":"5b1a3f42fc42d68fa1c292ad4c720a221a148ffe7735c2334933014a4056da00","mime":"video/mp4","bytes":1053596,"folderId":null,"trashedAt":null,"createdAt":1798322542391,"probe":{"width":640,"height":360,"durationMs":2005,"videoCodec":"h264","audioCodec":"aac","frameRate":24,"channels":2},"provenance":{"sourceIds":["7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5"],"operation":"film.trim","params":{"request":{"startSeconds":1,"endSeconds":3},"steps":[],"format":"h264","engine":{"id":"filmcraft-cli","version":"0.21.1"}}}},{"id":"7aee55ea-d0cb-4dcc-a56e-a344fb7c10e5","name":"motion.mp4","blob":"bf59e1396999d1f76fa0d5512c14ec54fac7b21e6d8f8c00fa5f5cdbd29eded0","mime":"video/mp4","bytes":361238,"folderId":null,"trashedAt":null,"createdAt":1798322538579,"probe":{"width":640,"height":360,"durationMs":4000,"videoCodec":"h264","frameRate":24},"provenance":null,"importReceipt":{"uploadId":"2d4d49f8-1037-4b05-a583-47a6c2240250","name":"motion.mp4","folderId":null}}]}
```

**Final reply:** Done. I imported motion.mp4 and used FilmCraft to cut 1.0s to 3.0s into a new MP4, **motion-trim.mp4**. It's in your Library root, and the original is unchanged.

The clip is 2 seconds, 640×360, 24 fps, H.264. One difference: I found no audio track in the original, but the export has a stereo AAC track. I expect it's silent, but I haven't listened to it.

## Turn 2 (ok)

**User:** Put that trimmed clip into a new widescreen video project. Add a caption that says SIGNAL from 0.2 to 1.8 seconds, then render it with burned-in captions and keep the caption sidecar.

### Tool call: search_tools

```
{"query":"create a new video timeline project widescreen","limit":10}
```

Result:

```
[{"id":"project.create","description":"Create a new empty video project with one Video track (index 0) and one Audio track (index 1), ready for clips. (truncated; describe_tool has the full text)","source":"command","score":16.428077949397714,"provenance":"first-party","inputSignature":"id: string, name: string, frameRate?: number","readOnly":false},{"id":"film.export","description":"Queue a FilmCraft job that exports a self-contained FilmCraft project or an OpenTimelineIO project with Library-linked clips to a new video. (truncated; describe_tool has the full text)","source":"command","score":11.98288441911068,"provenance":"first-party","inputSignature":"call describe_tool for the arguments","readOnly":false},{"id":"project.track.add","description":"Add a new empty Video or Audio track to a project timeline, appended or inserted at a zero-based index. (truncated; describe_tool has the full text)","source":"command","score":9.26967316534947,"provenance":"first-party","inputSignature":"id: string, revision: integer, kind: \"Video\"|\"Audio\", at?: integer","readOnly":false},{"id":"project.list","description":"List saved timeline video projects with their IDs, names, and current revisions. (truncated; describe_tool has the full text)","source":"command","score":7.360872492680378,"provenance":"first-party","inputSignature":"limit?: integer, after?: string","readOnly":true},{"id":"project.delete","description":"Permanently delete a saved video project with its timeline, captions  … [2205 more characters]
```

### Tool call: search_tools

```
{"query":"add a clip to a project timeline track","limit":10}
```

Result:

```
[{"id":"project.clip.add","description":"Place a segment of an active Library video or audio asset into a gap or at the end of a project timeline track. (truncated; describe_tool has the full text)","source":"command","score":19.087523756811734,"provenance":"first-party","inputSignature":"id: string, revision: integer, track: integer, at: {value: number, rate: number}, assetId: string, sourceStart: {value: number, rate: number}, duration: {value: number, rate: number}","readOnly":false},{"id":"project.track.add","description":"Add a new empty Video or Audio track to a project timeline, appended or inserted at a zero-based index. (truncated; describe_tool has the full text)","source":"command","score":15.911070317192063,"provenance":"first-party","inputSignature":"id: string, revision: integer, kind: \"Video\"|\"Audio\", at?: integer","readOnly":false},{"id":"project.get","description":"Read a saved timeline project with its current revision, tracks, clips, gaps, markers, and metadata. (truncated; describe_tool has the full text)","source":"command","score":11.763902703729665,"provenance":"first-party","inputSignature":"id: string","readOnly":true},{"id":"project.clip.move","description":"Move an existing timeline clip into empty space on a track of the same kind, leaving a gap at its old position. (truncated; describe_tool has the full text)","source":"command","score":11.472927367330792,"provenance":"first-party","inputSignature":"id: string, revision: integer, from: {track: … [2262 more characters]
```

### Tool call: search_tools

```
{"query":"add a caption to a video project","limit":10}
```

Result:

```
[{"id":"project.caption.generate","description":"Queue on-device recognition to write captions from the mixed sound of a video project. (truncated; describe_tool has the full text)","source":"command","score":21.078325642781593,"provenance":"first-party","inputSignature":"id: string, revision: integer, jobId: string, replace?: boolean","readOnly":false},{"id":"project.render","description":"Queue an asynchronous render of a saved timeline project revision to an MP4 video with audio from Audio tracks. (truncated; describe_tool has the full text)","source":"command","score":9.474588398675404,"provenance":"first-party","inputSignature":"id: string, revision: integer, preset: enum, burnCaptions?: boolean, jobId?: string, name?: string","readOnly":false},{"id":"project.track.add","description":"Add a new empty Video or Audio track to a project timeline, appended or inserted at a zero-based index. (truncated; describe_tool has the full text)","source":"command","score":9.42791431383838,"provenance":"first-party","inputSignature":"id: string, revision: integer, kind: \"Video\"|\"Audio\", at?: integer","readOnly":false},{"id":"project.clip.add","description":"Place a segment of an active Library video or audio asset into a gap or at the end of a project timeline track. (truncated; describe_tool has the full text)","source":"command","score":9.42452843686676,"provenance":"first-party","inputSignature":"id: string, revision: integer, track: integer, at: {value: number, rate: number}, a … [2090 more characters]
```

### Tool call: search_tools

```
{"query":"render a project with burned-in captions","limit":10}
```

Result:

```
[{"id":"project.render","description":"Queue an asynchronous render of a saved timeline project revision to an MP4 video with audio from Audio tracks. (truncated; describe_tool has the full text)","source":"command","score":29.333737632415804,"provenance":"first-party","inputSignature":"id: string, revision: integer, preset: enum, burnCaptions?: boolean, jobId?: string, name?: string","readOnly":false},{"id":"video.job.get","description":"Poll a video, project render, or automatic caption job by ID for its current state, progress, or result. (truncated; describe_tool has the full text)","source":"command","score":8.033676312232224,"provenance":"first-party","inputSignature":"id: string","readOnly":true},{"id":"project.delete","description":"Permanently delete a saved video project with its timeline, captions and undo history. (truncated; describe_tool has the full text)","source":"command","score":7.138753355015886,"provenance":"first-party","inputSignature":"id: string, revision: integer","readOnly":false},{"id":"project.caption.status","description":"Check whether Studio can write automatic captions on this computer. (truncated; describe_tool has the full text)","source":"command","score":6.798906896998952,"provenance":"first-party","inputSignature":"no arguments","readOnly":true},{"id":"project.caption.generate","description":"Queue on-device recognition to write captions from the mixed sound of a video project. (truncated; describe_tool has the full text)","source":"comma … [1950 more characters]
```

### Tool call: search_tools

```
{"query":"export caption sidecar SRT file","limit":10}
```

Result:

```
[{"id":"project.caption.export","description":"Export a project's saved caption cues as formatted SRT or WebVTT text. (truncated; describe_tool has the full text)","source":"command","score":14.176080074361899,"provenance":"first-party","inputSignature":"id: string, kind: \"srt\"|\"vtt\"","readOnly":true},{"id":"project.caption.import","description":"Replace a project's entire caption track from plain SRT or WebVTT text as one undoable revision. (truncated; describe_tool has the full text)","source":"command","score":11.198507670135001,"provenance":"first-party","inputSignature":"id: string, revision: integer, kind: \"srt\"|\"vtt\", text: string, replace: boolean","readOnly":false},{"id":"project.render","description":"Queue an asynchronous render of a saved timeline project revision to an MP4 video with audio from Audio tracks. (truncated; describe_tool has the full text)","source":"command","score":8.750281460240732,"provenance":"first-party","inputSignature":"id: string, revision: integer, preset: enum, burnCaptions?: boolean, jobId?: string, name?: string","readOnly":false},{"id":"film.job.cancel","description":"Cancel a queued or running FilmCraft job before it begins filing results. (truncated; describe_tool has the full text)","source":"command","score":5.0602086377834645,"provenance":"first-party","inputSignature":"id: string","readOnly":false},{"id":"video.job.get","description":"Poll a video, project render, or automatic caption job by ID for its current state, prog … [1929 more characters]
```

### Tool call: search_tools

```
{"query":"get render job status","limit":10}
```

Result:

```
[{"id":"video.job.get","description":"Poll a video, project render, or automatic caption job by ID for its current state, progress, or result. (truncated; describe_tool has the full text)","source":"command","score":14.512496297928124,"provenance":"first-party","inputSignature":"id: string","readOnly":true},{"id":"film.job.get","description":"Read the status, progress, Library output asset IDs, and any error details of a FilmCraft job. (truncated; describe_tool has the full text)","source":"command","score":8.78478891950331,"provenance":"first-party","inputSignature":"id: string","readOnly":true},{"id":"modules.engine.job.get","description":"Read the current status, phase, and byte progress of a module engine installation job. (truncated; describe_tool has the full text)","source":"command","score":8.551499792501412,"provenance":"first-party","inputSignature":"id: string","readOnly":true},{"id":"film.export","description":"Queue a FilmCraft job that exports a self-contained FilmCraft project or an OpenTimelineIO project with Library-linked clips to a new video. (truncated; describe_tool has the full text)","source":"command","score":7.2084319531811545,"provenance":"first-party","inputSignature":"call describe_tool for the arguments","readOnly":false},{"id":"project.render","description":"Queue an asynchronous render of a saved timeline project revision to an MP4 video with audio from Audio tracks. (truncated; describe_tool has the full text)","source":"command","score":6.7675 … [1714 more characters]
```

### Tool call: describe_tool

```
{"id":"project.create"}
```

Result:

```
{"description":"Create a new empty video project with one Video track (index 0) and one Audio track (index 1), ready for clips.\nUse when: Starting a new video or timeline project, including one for sound only.\nDon't use when: Importing an existing OpenTimelineIO timeline (use project.import instead), adding a track to an existing project (use project.track.add instead), or creating a design canvas (use canvas.document.create instead).\nArguments: id (fresh project UUID from studio.ids.new; idempotent on id retry), name (1–160 chars), and optional frameRate (frames per second up to 120, default 30).\nReturns: Created Project object at revision 0, or the existing project when this id already has the same name.\nSide effects: Inserts a new project in SQLite.\nFails when: conflict if this id belongs to a project with a different name or frame rate; invalid_input if fields fail validation.\nExample requests: \"create a new video project called Teaser\"; \"start an empty 24 fps timeline\".","readOnly":false,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"},"name":{"type":"string","minLength":1,"maxLength":160},"frameRate":{"type":"number","minimum":0.001,"maximum":120}},"required":["id","name"],"additionalPropertie … [464 more characters]
```

### Tool call: describe_tool

```
{"id":"project.clip.add"}
```

Result:

```
{"description":"Place a segment of an active Library video or audio asset into a gap or at the end of a project timeline track.\nUse when: Adding footage to a Video track, or music, voice or other sound to an Audio track, at a specific frame position in a video project.\nDon't use when: Moving a clip already on the timeline (use project.clip.move instead) or joining standalone clips outside a project (use video.concat instead).\nArguments: id (project UUID), revision (from project.get), track (zero-based track index), at ({ value, rate } project frame position >= 0), assetId (active Library asset UUID: video for a Video track; audio, or video with sound, for an Audio track), sourceStart ({ value, rate } >= 0), duration ({ value, rate } > 0).\nReturns: Updated Project object with incremented revision.\nSide effects: Inserts the clip into the project timeline in SQLite and adds an undo history step; original Library asset is unchanged.\nFails when: not_found if the project, track, or Library asset does not exist or is trashed; conflict if revision is stale or target space overlaps another clip; invalid_input if rational times are invalid or the asset does not suit the track kind.\nExample requests: \"drop this interview clip onto track 0 at frame 12\"; \"add 5 seconds of B-roll to the end of my timeline\".","readOnly":false,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0- … [2171 more characters]
```

### Tool call: describe_tool

```
{"id":"project.caption.update"}
```

Result:

```
{"description":"Save a complete replacement list of timed caption cues at the current project revision.\nUse when: Adding, editing, re-timing, or clearing subtitle cues programmatically in a timeline project.\nDon't use when: Importing raw SRT or WebVTT text (use project.caption.import instead) or exporting captions (use project.caption.export instead).\nArguments: id (project UUID), revision (current revision from project.get), cues (array of up to 500 { startMs, endMs, text } cues with endMs > startMs and plain text 1–1000 chars).\nReturns: Updated Project object with incremented revision.\nSide effects: Replaces the project's stored caption cues in SQLite and records an undoable history step.\nFails when: not_found if project id does not exist; conflict if revision is stale; invalid_input if any cue timing/text or count fails validation.\nExample requests: \"update the timing of my subtitle cues\"; \"add a new caption line at the start of the video\".","readOnly":false,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"},"revision":{"type":"integer","minimum":0,"maximum":9007199254740991},"cues":{"maxItems":500,"type":"array","items":{"type":"object","properties":{"startMs":{"type":"integer","minimum":0,"maximu … [776 more characters]
```

### Tool call: describe_tool

```
{"id":"project.render"}
```

Result:

```
{"description":"Queue an asynchronous render of a saved timeline project revision to an MP4 video with audio from Audio tracks. Clip volumes are kept as they are: no loudness normalization, only a peak limiter at -1.5 dBFS when two or more Audio tracks are mixed.\nUse when: Exporting an edited timeline project into a final MP4 Library asset, optionally burning in subtitles.\nDon't use when: Converting a single Library video clip (use video.transcode instead), exporting OTIO project text (use project.export instead), or polling render progress (use video.job.get instead).\nArguments: id (project UUID), revision (current revision from project.get), preset (renderPresetId, e.g. \"landscape-720p\"), optional burnCaptions (boolean, default false), optional jobId (fresh job UUID from studio.ids.new; reuse on retry so one render runs), and optional name (file name for the video; without it the video is named after the project, numbered if the Library already has that name).\nReturns: Render start result including jobId (poll with video.job.get; captions are also saved as a separate SRT asset when present).\nSide effects: Queues a background FFmpeg render job that publishes new Library asset(s) on completion.\nFails when: not_found if project or linked clip assets are missing; conflict if revision is stale; unavailable if FFmpeg is missing; busy if the video job queue is full; conflict if jobId was used for a different job; invalid_input if preset or fields are invalid.\nExample requ … [1561 more characters]
```

### Tool call: describe_tool

```
{"id":"project.caption.export"}
```

Result:

```
{"description":"Export a project's saved caption cues as formatted SRT or WebVTT text.\nUse when: Downloading or inspecting a project's subtitle track in SRT or WebVTT format.\nDon't use when: Exporting the whole timeline as OpenTimelineIO (use project.export instead) or burning captions into a rendered video (use project.render instead).\nArguments: id (project UUID from project.list) and kind (\"srt\" or \"vtt\").\nReturns: Object with text (formatted SRT or WebVTT string).\nSide effects: None; read-only export.\nFails when: not_found if project id does not exist; invalid_input if kind is invalid or stored caption data is unsupported.\nExample requests: \"export my project's subtitles as an SRT file\"; \"download the captions in WebVTT format\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"},"kind":{"type":"string","enum":["srt","vtt"]}},"required":["id","kind"],"additionalProperties":false},"usageNotes":"Use the project ID returned by project.list.","id":"project.caption.export","inputExample":{"id":"00000000-0000-4000-8000-000000000001","kind":"vtt"},"provenance":"first-party","inputSignature":"id: string, kind: \"srt\"|\"vtt\"","callAs":"gateway","call":"execute_readonly_delegated_tool( … [55 more characters]
```

### Tool call: describe_tool

```
{"id":"video.job.get"}
```

Result:

```
{"description":"Poll a video, project render, or automatic caption job by ID for its current state, progress, or result.\nUse when: Checking progress and retrieving the result after starting a video job, project.render, or project.caption.generate.\nDon't use when: Listing all video jobs (use video.jobs.list instead) or cancelling a job (use video.job.cancel instead).\nArguments: id (UUID of the job, not the source asset ID).\nReturns: Job object with id, request, state (queued/running/succeeded/failed/cancelled), progress (0–1 or null), result, code, message, errorId, updatedAt.\nSide effects: None; read-only job lookup.\nFails when: not_found if no video job exists with id; invalid_input if id is not a UUID.\nExample requests: \"is my video trim job finished yet?\"; \"check the progress of this MP4 render\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"}},"required":["id"],"additionalProperties":false},"usageNotes":"Use the ID from queuing the job or video.jobs.list, not the asset ID.","id":"video.job.get","inputExample":{"id":"00000000-0000-4000-8000-000000000001"},"provenance":"first-party","inputSignature":"id: string","callAs":"gateway","call":"execute_readonly_delegated_tool({\"toolId … [37 more characters]
```

### Tool call: describe_tool

```
{"id":"project.get"}
```

Result:

```
{"description":"Read a saved timeline project with its current revision, tracks, clips, gaps, markers, and metadata.\nUse when: Opening a project to inspect its tracks/clips or fetching its current revision before making any project edit.\nDon't use when: Browsing all saved projects (use project.list instead) or exporting OTIO JSON text (use project.export instead).\nArguments: id (project UUID from project.list).\nReturns: Project object with id, revision, and document ({ name, metadata, globalStart, stack, tracks }).\nSide effects: None; read-only lookup.\nFails when: not_found if no project exists with id; invalid_input if id is not a UUID.\nExample requests: \"open my timeline project and show its tracks\"; \"get the current revision of this video project\".","readOnly":true,"inputSchema":{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","properties":{"id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"}},"required":["id"],"additionalProperties":false},"usageNotes":"Use the project ID returned by project.list.","id":"project.get","inputExample":{"id":"00000000-0000-4000-8000-000000000001"},"provenance":"first-party","inputSignature":"id: string","callAs":"gateway","call":"execute_readonly_delegated_tool({\"toolId\":\"project.get\",\"input\":{}})"}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"studio.ids.new","input":{"count":2}}
```

Result:

```
{"ids":["2e53a086-6c2f-4786-8894-d75bc493a9a8","8f1a2d2b-aaa8-467d-bbf8-79f07203c542"]}
```

### Tool call: execute_delegated_tool

```
{"toolId":"project.create","input":{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","name":"SIGNAL","frameRate":24}}
```

Result:

```
{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":0,"document":{"name":"SIGNAL","metadata":{},"globalStart":{"value":0,"rate":24},"stack":{"name":"","metadata":{},"markers":[]},"tracks":[{"name":"","metadata":{},"markers":[],"kind":"Video","items":[]},{"name":"","metadata":{},"markers":[],"kind":"Audio","items":[]}]}}
```

### Tool call: execute_delegated_tool

```
{"toolId":"project.clip.add","input":{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":0,"track":0,"at":{"value":0,"rate":24},"assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","sourceStart":{"value":0,"rate":24},"duration":{"value":48,"rate":24}}}
```

Result:

```
{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":1,"document":{"name":"SIGNAL","metadata":{},"globalStart":{"value":0,"rate":24},"stack":{"name":"","metadata":{},"markers":[]},"tracks":[{"name":"","metadata":{},"markers":[],"kind":"Video","items":[{"name":"motion-trim.mp4","metadata":{"sanaa":{"assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81"}},"markers":[],"kind":"clip","range":{"start":{"value":0,"rate":24},"duration":{"value":48,"rate":24}},"reference":{"key":"DEFAULT_MEDIA","name":"motion-trim.mp4","targetUrl":null,"availableRange":{"start":{"value":0,"rate":1000},"duration":{"value":2005,"rate":1000}},"metadata":{}}}]},{"name":"","metadata":{},"markers":[],"kind":"Audio","items":[]}]}}
```

### Tool call: execute_delegated_tool

```
{"toolId":"project.caption.update","input":{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":1,"cues":[{"startMs":200,"endMs":1800,"text":"SIGNAL"}]}}
```

Result:

```
{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":2,"document":{"name":"SIGNAL","metadata":{"sanaa":{"captions":{"version":1,"cues":[{"startMs":200,"endMs":1800,"text":"SIGNAL"}]}}},"globalStart":{"value":0,"rate":24},"stack":{"name":"","metadata":{},"markers":[]},"tracks":[{"name":"","metadata":{},"markers":[],"kind":"Video","items":[{"name":"motion-trim.mp4","metadata":{"sanaa":{"assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81"}},"markers":[],"kind":"clip","range":{"start":{"value":0,"rate":24},"duration":{"value":48,"rate":24}},"reference":{"key":"DEFAULT_MEDIA","name":"motion-trim.mp4","targetUrl":null,"availableRange":{"start":{"value":0,"rate":1000},"duration":{"value":2005,"rate":1000}},"metadata":{}}}]},{"name":"","metadata":{},"markers":[],"kind":"Audio","items":[]}]}}
```

### Tool call: execute_delegated_tool

```
{"toolId":"project.render","input":{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":2,"preset":"landscape-720p","burnCaptions":true,"jobId":"8f1a2d2b-aaa8-467d-bbf8-79f07203c542"}}
```

Result:

```
{"jobId":"8f1a2d2b-aaa8-467d-bbf8-79f07203c542"}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"video.job.get","input":{"id":"8f1a2d2b-aaa8-467d-bbf8-79f07203c542"}}
```

Result:

```
{"id":"8f1a2d2b-aaa8-467d-bbf8-79f07203c542","request":{"operation":"render","plan":{"projectId":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":2,"preset":"landscape-720p","fps":24,"duration":{"value":48,"rate":24},"video":[{"kind":"clip","assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","sourceStart":{"value":0,"rate":24},"start":{"value":0,"rate":24},"duration":{"value":48,"rate":24}}],"audio":[],"captions":[{"startMs":200,"endMs":1800,"text":"SIGNAL"}],"burnCaptions":true,"title":"SIGNAL"}},"state":"succeeded","progress":1,"result":{"assetId":"eb4534b8-5c08-4463-b5c7-d7746407b5a7","probe":{"width":1280,"height":720,"durationMs":2000,"videoCodec":"h264","audioCodec":"aac","frameRate":24,"channels":2}},"message":null,"updatedAt":1798322571320}
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"library.list","input":{}}
```

Result:

```
{"items":[{"id":"eb4534b8-5c08-4463-b5c7-d7746407b5a7","name":"SIGNAL-render.mp4","blob":"566d3113d404c545d251ab02451db2544ab2b96229abf47cd3a930f8923489de","mime":"video/mp4","bytes":351357,"folderId":null,"trashedAt":null,"createdAt":1798322571314,"probe":{"width":1280,"height":720,"durationMs":2000,"videoCodec":"h264","audioCodec":"aac","frameRate":24,"channels":2},"provenance":{"sourceIds":["169ff000-eb34-4c0b-83e5-e1d8a308ca81"],"operation":"video.render","params":{"operation":"render","plan":{"projectId":"2e53a086-6c2f-4786-8894-d75bc493a9a8","revision":2,"preset":"landscape-720p","fps":24,"duration":{"value":48,"rate":24},"video":[{"kind":"clip","assetId":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","sourceStart":{"value":0,"rate":24},"start":{"value":0,"rate":24},"duration":{"value":48,"rate":24}}],"audio":[],"captions":[{"startMs":200,"endMs":1800,"text":"SIGNAL"}],"burnCaptions":true,"title":"SIGNAL"},"sidecarAssetId":"8080d6db-64a8-460e-9eed-a8a75bba0da4"}}},{"id":"8080d6db-64a8-460e-9eed-a8a75bba0da4","name":"SIGNAL-render.srt","blob":"a048a5535213b92fab54eb8e2fa30bdb838428865d555b21ef582ad27145da08","mime":"application/x-subrip","bytes":39,"folderId":null,"trashedAt":null,"createdAt":1798322571314,"probe":{},"provenance":{"sourceIds":["169ff000-eb34-4c0b-83e5-e1d8a308ca81"],"operation":"project.caption.export","params":{"renderId":"8f1a2d2b-aaa8-467d-bbf8-79f07203c542"}}},{"id":"169ff000-eb34-4c0b-83e5-e1d8a308ca81","name":"motion-trim.mp4","blob":"5b1a3f42fc42d68fa1c29 … [929 more characters]
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"project.caption.export","input":{"id":"2e53a086-6c2f-4786-8894-d75bc493a9a8","kind":"srt"}}
```

Result:

```
{"text":"1\n00:00:00,200 --> 00:00:01,800\nSIGNAL\n"}
```

**Final reply:** Rendered. The new project is **SIGNAL** (24 fps, matching your clip), with the 2-second trimmed clip and the caption "SIGNAL" from 0.2s to 1.8s.

Both files are in your Library root:
- **SIGNAL-render.mp4**: 1280×720 widescreen, 2 seconds, with the caption burned in
- **SIGNAL-render.srt**: the caption sidecar, with the same text and timing

I chose 720p because the source is only 640×360. I can render it at 1080p if your delivery needs that. I checked the render settings and file details but haven't watched the video, so give the caption's look a quick check.

