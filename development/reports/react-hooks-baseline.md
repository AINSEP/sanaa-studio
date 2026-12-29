# React hook lint baseline

Inventory from `development/hooks-baseline.json` at the start of the React effects cleanup. Line numbers refer to that revision.

## `react(exhaustive-effect-dependencies)` (20)

- [`apps/studio/src/command-palette/PaletteDialog.tsx:29`](../../apps/studio/src/command-palette/PaletteDialog.tsx#L29) — Found extra effect dependencies
- [`apps/studio/src/editor-frame/files.ts:23`](../../apps/studio/src/editor-frame/files.ts#L23) — Found extra effect dependencies
- [`apps/studio/src/modules/catalog.ts:35`](../../apps/studio/src/modules/catalog.ts#L35) — Found extra effect dependencies
- [`apps/studio/src/pages/AppearancePage.tsx:68`](../../apps/studio/src/pages/AppearancePage.tsx#L68) — Found extra effect dependencies
- [`apps/studio/src/pages/AppearancePage.tsx:153`](../../apps/studio/src/pages/AppearancePage.tsx#L153) — Found extra effect dependencies
- [`apps/studio/src/pages/LocalAccess.tsx:22`](../../apps/studio/src/pages/LocalAccess.tsx#L22) — Found extra effect dependencies
- [`apps/studio/src/pages/ModulesPage.tsx:167`](../../apps/studio/src/pages/ModulesPage.tsx#L167) — Found extra effect dependencies
- [`apps/studio/src/pages/PrivacySettings.tsx`](../../apps/studio/src/pages/PrivacySettings.tsx) — Found extra effect dependencies
- [`apps/studio/src/pages/ProjectCaptionGeneration.tsx:55`](../../apps/studio/src/pages/ProjectCaptionGeneration.tsx#L55) — Found missing/extra effect dependencies
- [`apps/studio/src/pages/ProjectPreview.tsx:74`](../../apps/studio/src/pages/ProjectPreview.tsx#L74) — Found extra effect dependencies
- [`apps/studio/src/pages/canvas-interaction.ts:75`](../../apps/studio/src/pages/canvas-interaction.ts#L75) — Found extra effect dependencies
- [`apps/studio/src/pages/canvas-interaction.ts:58`](../../apps/studio/src/pages/canvas-interaction.ts#L58) — Found missing effect dependencies
- [`apps/studio/src/pages/craft-workspace.tsx:39`](../../apps/studio/src/pages/craft-workspace.tsx#L39) — Found extra effect dependencies
- [`apps/studio/src/pages/project-model.ts:82`](../../apps/studio/src/pages/project-model.ts#L82) — Found missing effect dependencies
- [`apps/studio/src/shared/hooks.ts:64`](../../apps/studio/src/shared/hooks.ts#L64) — Found extra effect dependencies
- [`apps/studio/src/shell/bell.ts:19`](../../apps/studio/src/shell/bell.ts#L19) — Found extra effect dependencies
- [`apps/studio/src/shell/page-slots.tsx:125`](../../apps/studio/src/shell/page-slots.tsx#L125) — Found missing/extra effect dependencies
- [`packages/canvas-konva/src/camera.ts:39`](../../packages/canvas-konva/src/camera.ts#L39) — Found extra effect dependencies
- [`packages/canvas-konva/src/view.tsx:33`](../../packages/canvas-konva/src/view.tsx#L33) — Found missing effect dependencies
- [`packages/canvas-sketch/src/view.tsx:80`](../../packages/canvas-sketch/src/view.tsx#L80) — Found missing/extra effect dependencies

## `react(set-state-in-effect)` (3)

- [`apps/studio/src/pages/canvas-documents.ts:40`](../../apps/studio/src/pages/canvas-documents.ts#L40) — Calling setState synchronously within an effect can trigger cascading renders
- [`apps/studio/src/pages/canvas-documents.ts:34`](../../apps/studio/src/pages/canvas-documents.ts#L34) — Calling setState synchronously within an effect can trigger cascading renders
- [`apps/studio/src/shell/bell.ts:18`](../../apps/studio/src/shell/bell.ts#L18) — Calling setState synchronously within an effect can trigger cascading renders

## `react-hooks(exhaustive-deps)` (15)

- [`apps/studio/src/command-palette/PaletteDialog.tsx:29`](../../apps/studio/src/command-palette/PaletteDialog.tsx#L29) — React Hook useLayoutEffect has a complex expression in the dependency array.
- [`apps/studio/src/editor-frame/files.ts:30`](../../apps/studio/src/editor-frame/files.ts#L30) — React Hook useCallback has a missing dependency: 'session'
- [`apps/studio/src/pages/ProjectCaptionGeneration.tsx:55`](../../apps/studio/src/pages/ProjectCaptionGeneration.tsx#L55) — React Hook useEffect has a missing dependency: 'statusRead'
- [`apps/studio/src/pages/canvas-fonts.ts:26`](../../apps/studio/src/pages/canvas-fonts.ts#L26) — React Hook useEffect has a complex expression in the dependency array.
- [`apps/studio/src/pages/canvas-interaction.ts:57`](../../apps/studio/src/pages/canvas-interaction.ts#L57) — React Hook useEffect has a missing dependency: 'release'
- [`apps/studio/src/pages/project-model.ts:81`](../../apps/studio/src/pages/project-model.ts#L81) — React Hook useEffect has missing dependencies: 'say', 'accept', and 'select'
- [`apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx:27`](../../apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx#L27) — React Hook useMemo has a missing dependency: 'model'
- [`apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx:27`](../../apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx#L27) — React Hook useMemo has unnecessary dependency: gesture
- [`apps/studio/src/shared/chat-cleanup.ts:69`](../../apps/studio/src/shared/chat-cleanup.ts#L69) — React Hook useEffect has an unnecessary dependency: selecting.
- [`apps/studio/src/shared/hooks.ts:102`](../../apps/studio/src/shared/hooks.ts#L102) — React Hook useMemo has a missing dependency: 'schema'
- [`apps/studio/src/shell/page-slots.tsx:125`](../../apps/studio/src/shell/page-slots.tsx#L125) — React Hook useEffect has missing dependencies: 'key', 'value', and 'id'
- [`packages/canvas-sketch/src/view.tsx:80`](../../packages/canvas-sketch/src/view.tsx#L80) — React Hook useEffect has a missing dependency: 'viewport'
- [`packages/canvas-sketch/src/view.tsx:62`](../../packages/canvas-sketch/src/view.tsx#L62) — React Hook useMemo has a missing dependency: 'frame'
- [`packages/canvas-sketch/src/view.tsx:62`](../../packages/canvas-sketch/src/view.tsx#L62) — React Hook useMemo has unnecessary dependency: props.artboardId
- [`packages/canvas-sketch/src/view.tsx:62`](../../packages/canvas-sketch/src/view.tsx#L62) — React Hook useMemo has unnecessary dependency: props.document.revision

## `react-hooks(rules-of-hooks)` (5)

- [`apps/desktop/scripts/smoke-launch.mjs:38`](../../apps/desktop/scripts/smoke-launch.mjs#L38) — React Hook "useStudio" cannot be called at the top level. React Hooks must be called in a React function component or a custom React Hook function.
- [`apps/server/src/adapters/media/caption-wave.ts:13`](../../apps/server/src/adapters/media/caption-wave.ts#L13) — React Hook "use" is called in function "readCaptionWave" that is neither a React function component nor a custom React Hook function. React component names must start with an uppercase letter. React Hook names must start with the word "use".
- [`features/pdfcraft/src/documents/run.ts:23`](../../features/pdfcraft/src/documents/run.ts#L23) — React Hook "use" is called in function "staged" that is neither a React function component nor a custom React Hook function. React component names must start with an uppercase letter. React Hook names must start with the word "use".
- [`features/project/tests/caption-generation.test.ts:62`](../../features/project/tests/caption-generation.test.ts#L62) — React Hook "use" is called in function "Anonymous" that is neither a React function component nor a custom React Hook function. React component names must start with an uppercase letter. React Hook names must start with the word "use".
- [`packages/craft/src/open-copy.ts:30`](../../packages/craft/src/open-copy.ts#L30) — React Hook "use" is called in function "staged" that is neither a React function component nor a custom React Hook function. React component names must start with an uppercase letter. React Hook names must start with the word "use".
