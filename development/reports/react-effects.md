# React effects cleanup

The [starting inventory](react-hooks-baseline.md) groups all 43 baseline entries by rule and file.

## Parts 2 and 3

Canvas document choice and deletion history are reconciled before the commit. The existing canvas hook test covers first selection, polling suppression and advancing past a deleted drawing while the list is stale.

The derived-state rule is enabled in `.oxlintrc-hooks.json` and had no reported cases. The two Canvas entries reported under the synchronous state rule tracked selection and deletion history across reads.

The Activity bell retains its timestamp update in `apps/studio/src/shell/bell.ts:15`. It captures the wall clock when Activity is viewed and keeps the timestamp in memory even when storage is disabled. Counting directly from the activity payload would lose that distinction. Removing `activity` from its dependencies would stop acknowledging arrivals while Activity is open.

## Part 4

Editor install captures the invocation function. Caption status rechecks on focus with the current retry callback. Canvas interaction cleanup keys its callback to the existing scope. Project deletion performs the latest leave action only when the deletion condition changes.

The Privacy Settings extra-dependency baseline entry was already stale on the starting revision. The live audit reports 33 warnings after cleanup, with zero new warnings. The baseline retains the entries listed by `pnpm lint:hooks`.

The remaining extra dependencies include refresh stamps, job state, activity changes, menu signatures and DOM selection identifiers. They intentionally trigger work when those inputs change. Page-slot registration and the timeline and Sketch adapters still need dedicated verification before their dependencies can change. The rules-of-hooks entries refer to non-React callback names.

The page-slot effect at `apps/studio/src/shell/page-slots.tsx:125` intentionally registers by signature. A fresh value callback on every render would repeatedly update the store. The timeline memo at `apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx:27` tracks the model fields it reads and a gesture counter that restores the widget's mutated rows. The read memo at `apps/studio/src/shared/hooks.ts:102` keys off cached data. Several callers build schemas inline, and using those schema identities would reparse and replace values on unrelated renders. The Sketch projection at `packages/canvas-sketch/src/view.tsx:62` keys off authoritative document edits and the selected artboard. The Sketch viewport at line 81 keys off camera scalars so selection and document updates do not send the same camera back to the widget. The Konva transformer at `packages/canvas-konva/src/view.tsx:33` already tracks the scene and selection it reads.

## Part 5

React Compiler 1.0.0 was tried on `apps/studio/src/pages/AppearancePage.tsx` in a temporary Vite build. A Babel counter inserted after compilation counted the same seven component functions in both builds. Chromium started in Light mode, then switched to Dark, Light and System with a controlled clock. JS size sums every emitted JS asset. Gzip size sums individually compressed assets.

| Measurement | Compiler off | Compiler on |
| --- | ---: | ---: |
| AppearancePage renders | 5 | 5 |
| Renders across measured components | 51 | 51 |
| Emitted JS, bytes | 11,516,741 | 11,519,992 |
| Gzipped JS, bytes | 3,851,520 | 3,853,049 |

Both builds passed. Render counts were identical and compressed JavaScript grew by 1,529 bytes. The temporary compiler dependencies were removed.

## Part 6

The root and page area record React commit timings through Jini's existing browser observability port. The root uses the `studio` ID and the page uses its route pattern. The profiling renderer is selected in production builds. The Profiler boundaries emit no DOM elements. A built-app Chromium check sent five render samples for `studio` and `/settings` through the existing diagnostics endpoint, which accepted the batch.
