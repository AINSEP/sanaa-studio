# Transcript: 25-unsupported-format

## Turn 1 (ok)

**User:** This is a floor plan from my architect. Can you open it and turn it into a picture?

Studio refused these uploads:
- drawing.dwg: Stage drawing.dwg: invalid_input Choose a supported image (including GIF), video, audio, SVG, PDF, PPTX, PSD, Figma, Penpot, IDML, JSON, XML or Craft project file.

### Tool call: search_tools

```
{"query":"read the current page context, including installable modules"}
```

Result:

```
[{"id":"get_page_context","description":"Read the active Studio page, current selection, visible entity IDs, and optional modules available to install. (truncated; describe_tool has the full text)","source":"command","score":18.515251942984165,"provenance":"first-party","inputSignature":"no arguments","readOnly":true},{"id":"modules.engine.job.get","description":"Read the current status, phase, and byte progress of a module engine installation job. (truncated; describe_tool has the full text)","source":"command","score":10.253157964869393,"provenance":"first-party","inputSignature":"id: string","readOnly":true},{"id":"modules.install","description":"Enable an optional Studio catalog module whose engine is already ready. (truncated; describe_tool has the full text)","source":"command","score":7.081129092292554,"provenance":"first-party","inputSignature":"id: string","readOnly":false},{"id":"modules.engine.install","description":"Download a catalog module's engine archive if needed and enable the module asynchronously. (truncated; describe_tool has the full text)","source":"command","score":7.001070050565325,"provenance":"first-party","inputSignature":"id: string","readOnly":false},{"id":"modules.engine.cancel","description":"Request cancellation of a running module engine installation job. (truncated; describe_tool has the full text)","source":"command","score":6.700346259212446,"provenance":"first-party","inputSignature":"id: string","readOnly":false}]
```

### Tool call: search_tools

```
{"query":"import or convert a CAD DWG floor plan drawing file into an image","limit":15}
```

Result:

```
[{"id":"photo.export","description":"Queue a PhotoCraft job that exports a Library image or PSD as a new flat PNG, JPEG, or WebP file. (truncated; describe_tool has the full text)","source":"command","score":7.556788869389642,"provenance":"first-party","inputSignature":"id: string, assetId: string, format: \"png\"|\"jpeg\"|\"webp\", stripMetadata?: boolean, quality?: integer","readOnly":false},{"id":"canvas.layer.add","description":"Add a new image, text, shape, vector path, or group layer to a Canvas artboard. (truncated; describe_tool has the full text)","source":"command","score":5.943181230299648,"provenance":"first-party","inputSignature":"documentId: string, artboardId: string, revision: integer, layer: {id: string, name: string, parentId: any, bounds: object, rotation: number, content: any, opacity?: number, locked?: boolean, hidden?: boolean, resize?: object}","readOnly":false},{"id":"chat.attachment.save_to_library","description":"Save a file attached to the current message into the Library. (truncated; describe_tool has the full text)","source":"command","score":5.810654408100631,"provenance":"first-party","inputSignature":"id: string, folderId?: any","readOnly":false},{"id":"project.caption.import","description":"Replace a project's entire caption track from plain SRT or WebVTT text as one undoable revision. (truncated; describe_tool has the full text)","source":"command","score":4.923682836783204,"provenance":"first-party","inputSignature":"id: string, revision: i … [3968 more characters]
```

### Tool call: execute_readonly_delegated_tool

```
{"toolId":"get_page_context"}
```

Result:

```
{"route":"/library","selectedIds":[],"visibleIds":[],"folderId":null,"installableModules":[{"id":"lightcraft","name":"LightCraft","description":"Develop and export Library photos with LightCraft.","downloadBytes":252887062,"state":"install to use"},{"id":"pdfcraft","name":"PdfCraft","description":"Inspect, merge, split, compress and export Library PDFs.","downloadBytes":211697505,"state":"install to use"},{"id":"soundcraft","name":"SoundCraft","description":"Inspect, trim, mix and export Library audio.","downloadBytes":41530872,"state":"install to use"},{"id":"texturecraft","name":"TextureCraft","description":"Create and inspect textures for 3D surfaces and export them as Library images.","downloadBytes":83227992,"state":"install to use"},{"id":"effectcraft","name":"EffectCraft","description":"Apply visual effects to Library videos and export the results.","downloadBytes":149788057,"state":"install to use"},{"id":"deckcraft","name":"DeckCraft","description":"Inspect and edit Library presentations, and export slides to PDF.","downloadBytes":125713637,"state":"install to use"},{"id":"vectorcraft","name":"VectorCraft","description":"Inspect and edit vector artwork, convert Library images and export SVG, PNG or PDF.","downloadBytes":349471228,"state":"install to use"},{"id":"materialcraft","name":"MaterialCraft","description":"Inspect, create and export procedural materials.","downloadBytes":119119609,"state":"install to use"},{"id":"filmcraft","name":"FilmCraft","description":"I … [647 more characters]
```

### Tool call: search_tools

```
{"query":"render a PDF page from the Library to a PNG image or place a PDF page on a canvas","limit":25}
```

Result:

```
[{"id":"canvas.export.png","description":"Export a Canvas artboard as a new PNG image asset saved in the media Library. (truncated; describe_tool has the full text)","source":"command","score":14.647539858009223,"provenance":"first-party","inputSignature":"documentId: string, artboardId: string, id: string","readOnly":false},{"id":"canvas.artboard.preview","description":"Render a Canvas artboard as an inline PNG image preview without saving an asset to the Library. (truncated; describe_tool has the full text)","source":"command","score":12.586487013320122,"provenance":"first-party","inputSignature":"documentId: string, artboardId: string, maxSize?: integer","readOnly":true},{"id":"photo.export","description":"Queue a PhotoCraft job that exports a Library image or PSD as a new flat PNG, JPEG, or WebP file. (truncated; describe_tool has the full text)","source":"command","score":7.117779475238748,"provenance":"first-party","inputSignature":"id: string, assetId: string, format: \"png\"|\"jpeg\"|\"webp\", stripMetadata?: boolean, quality?: integer","readOnly":false},{"id":"canvas.media.links","description":"Inspect all image layers on an artboard and report whether each linked Library asset is available or missing. (truncated; describe_tool has the full text)","source":"command","score":6.13354495035478,"provenance":"first-party","inputSignature":"documentId: string, artboardId: string","readOnly":true},{"id":"asset.look","description":"Show a Library picture to the AI as an inli … [7796 more characters]
```

**Final reply:** I can't open that one yet. It's a DWG, the AutoCAD drawing format. Studio refused the upload, and I found no converter for it here, including among the optional add-ons. So I haven't seen your plan and nothing has been made.

**What to ask your architect for** (any one of these):
- **SVG (best if you want it restyled):** I can bring it in as editable shapes, so we can change colors and line weights and add room fills.
- **A high-resolution PNG or JPG:** this is already a picture. I can lay it out with a title and room labels, but the lines themselves won't be editable.

A PDF will upload too, but I didn't find a way here to turn a PDF page into a picture, so SVG or PNG is safer.

Here's a note you can forward:

> Could you export the floor plan from the DWG as an SVG, or failing that a high-resolution PNG? White background, with room names and dimensions showing, please.

If you already have a PNG or a screenshot of the plan, you can upload that now.

**What kind of picture do you want?** For example, a clean black-and-white plan, or a colored one with room labels for showing to other people.

## Turn 2 (ok)

**User:** Is there any way to get it in here?

**Final reply:** Yes, but it has to be converted outside Studio first. Renaming the file won't work.

**The quickest way if you can't wait for your architect:**
1. Open the DWG in a free viewer. **Autodesk Viewer** (viewer.autodesk.com) runs in a browser and may ask you to sign in. It uploads the plan to Autodesk, so check that's OK if the plan is private. On Windows, **DWG TrueView** is a free program that opens it on your own computer.
2. Zoom so the whole plan fills the screen.
3. Take a screenshot (**Cmd+Shift+4** on a Mac, **Windows+Shift+S** on Windows).
4. Upload the screenshot here.

A screenshot is fine for a first look or a simple presentation picture. Small dimension text may come out blurry, so for printing or anything large, ask your architect for the SVG or high-resolution PNG.

Once it's in, I can put it on a canvas, add a title and room labels, and export it as a PNG.

