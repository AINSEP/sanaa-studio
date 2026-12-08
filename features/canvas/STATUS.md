# Canvas status

- Design and Photo default to the Konva editor. Sketch defaults to the published Jini Excalidraw binding. Each document can keep or override its mode's default engine.
- Layers, paths, transforms and sketch ink stay in the Sanaa document. Selection and camera state are shared workspace state outside the undo ledger.
- Direct movement, resize and rotation support atomic multi-layer edits. Dragging near artboard or layer alignment points shows snapping guides.
- Simple SVG import and Paper.js union, subtraction and intersection create editable path layers. The headless SVG painter remains useful for Sharp PNG export and for the backing artwork in Sketch.
- Memory and SQLite share the document contract. Both canvas adapters and the Paper adapter run their feature-owned port conformance suites.
- Each committed command or batch autosaves atomically with a new revision. SQLite persists the undo and redo cursor. Image layers retain stable library IDs and can be relinked.
- Design supports marquee, layer-stack reorder, copy/paste, duplicate, lock/hide, alignment/distribution, keyboard tools, and on-canvas text editing. Sketch keeps non-ink artwork as backing layers.
- Advanced SVG and path editing and richer typography remain open.
