# React effects cleanup

The [starting inventory](react-hooks-baseline.md) groups all 43 baseline entries by rule and file.

## Parts 2 and 3

Canvas document choice and deletion history are reconciled before the commit. The existing canvas hook test covers first selection, polling suppression and advancing past a deleted drawing while the list is stale.

Part 3 was skipped. The derived-state rule is enabled in `.oxlintrc-hooks.json:13` and had no reported cases. The two Canvas entries reported under the synchronous state rule tracked selection and deletion history across reads.

The Activity bell retains its timestamp update in `apps/studio/src/shell/bell.ts:15`. It captures the wall clock when Activity is viewed and keeps the timestamp in memory even when storage is disabled. Counting directly from the activity payload would lose that distinction. Removing `activity` from its dependencies would stop acknowledging arrivals while Activity is open.

## Part 4

Editor install captures the invocation function. Caption status rechecks on focus with the current retry callback. Canvas interaction cleanup keys its callback to the existing scope. Project deletion performs the latest leave action only when the deletion condition changes.

The Privacy Settings baseline entry was already stale. The effect had already moved to explicit cache dependencies at `apps/studio/src/pages/PrivacySettings.tsx:44`. The baseline fell from 43 entries to 33, with zero new warnings.

The extra-dependency warnings capture intentional triggers. Local Access, Project Preview and Canvas interaction refresh on session stamps. Craft assets refresh on revision. Editor files recheck after job state changes, and catalog cleanup aborts work when the API changes. The command palette and Modules page wait for DOM targets to appear or move. Appearance effects remeasure after theme changes, the chat selection flag opens the history list, and success changes restart notice dismissal. The Konva camera discards a local draft when authoritative coordinates change. The font outline effect watches the set of installed font IDs. The five rules-of-hooks entries refer to ordinary functions named `use` or `useStudio`.

The page-slot effect at `apps/studio/src/shell/page-slots.tsx:125` intentionally registers by signature. A fresh value callback on every render would repeatedly update the store. The timeline memo at `apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx:27` tracks the model fields it reads and a gesture counter that restores the widget's mutated rows. The read memo at `apps/studio/src/shared/hooks.ts:102` keys off cached data. Several callers build schemas inline, and using those schema identities would reparse and replace values on unrelated renders. The Sketch projection at `packages/canvas-sketch/src/view.tsx:62` keys off authoritative document edits and the selected artboard. The Sketch viewport at line 81 keys off camera scalars so selection and document updates do not send the same camera back to the widget. The Konva transformer at `packages/canvas-konva/src/view.tsx:33` already tracks the scene and selection it reads.

## Part 5

React Compiler 1.0.0 was tried on `apps/studio/src/pages/AppearancePage.tsx` in a temporary Vite build. A Babel counter inserted after compilation counted the same seven component functions in both builds. Chromium started in Light mode, then switched to Dark, Light and System with a controlled clock. JS size sums every emitted JS asset. Gzip size sums individually compressed assets.

| Measurement | Compiler off | Compiler on |
| --- | ---: | ---: |
| AppearancePage renders | 5 | 5 |
| Renders across measured components | 51 | 51 |
| Emitted JS, bytes | 11,516,741 | 11,519,992 |
| Gzipped JS, bytes | 3,851,520 | 3,853,049 |

Both builds passed and the enabled build imported the compiler runtime. Early trial attempts used ambiguous page and control selectors, and a text-based counter missed transformed functions. The final trial used the Appearance section, actual radio controls and AST counters. Render counts were identical and compressed JavaScript grew by 1,529 bytes. The temporary compiler dependencies were removed.

## Part 6

The root and page area record React commit timings through Jini's existing browser observability port. The root uses the `studio` ID and the page uses its route pattern. The profiling renderer is selected in production builds. The Profiler boundaries emit no DOM elements. The final built-app Chromium check sent six render samples for `studio` and `/settings` through the existing diagnostics endpoint, which accepted the batch.

## Checks

The repository pins pnpm 10.33.2. The workspace initially picked up pnpm 11. The first frozen install asked for a terminal, and the noninteractive retry rejected ignored lifecycle scripts. The frozen install passed with `CI=true npx --yes pnpm@10.33.2 install --frozen-lockfile`. A read-only lint invocation also hit pnpm 11's implicit install check. Subsequent checks used the pinned runner and the installed dependencies.

| Command | Result |
| --- | --- |
| `pnpm lint:ox`, `pnpm lint:hooks`, `pnpm lint:es` | Passed on rerun. Hook lint reported 33 known warnings and zero new warnings. ESLint reported two existing file-length warnings. |
| `pnpm boundaries`, `pnpm parity`, `pnpm i18n-check`, `pnpm metrics`, `pnpm jini-first` | Passed. |
| `pnpm typecheck:node`, `pnpm typecheck:dom` | Passed with tsrs 7.1.0-rc.2. No tsrs mismatch observed. |
| `pnpm build` | Passed for the final production configuration. |
| `node --conditions=@sanaa/source --import tsx --test` with the Canvas views, editor frame, caption status, project deletion, page events and static cache test files | Passed. These cover polling and stale replies, install callbacks, focus-triggered reads, deleting the open project, the diagnostics batch and Vite cache hashes. |
| `node --conditions=@sanaa/source --import tsx --test apps/server/tests/bundle-smoke.test.ts` | Passed all nine tests in isolation with LGPL FFmpeg on PATH. |
| Built-app Chromium diagnostics and teardown checks | Passed. The production diagnostics endpoint accepted both Profiler IDs. A held route response proved the sweep teardown issue and fix. |
| `git diff --check origin/main` | Passed. |
| `pnpm check` | The first run ended with 1,687 passed, one failed and two platform skips. The LGPL-only run ended with 1,680 passed, nine failed and two platform skips. The individual command results and causes are described here. |
| `pnpm exec playwright-core install chromium` | The download host returned HTTP 403. The pinned browser could not be installed in Cloud. |
| `pnpm test:shell-browser` | Both the starting and final builds had the same four menu-row mismatches on the available Cloud Chromium. Light desktop and narrow were 3.55% and 5.78%. Dark desktop and narrow were 3.44% and 5.61%. Four direct screenshots of the starting and changed builds matched byte for byte under the same browser. |
| `pnpm test:shell-sweep` | The first run on Cloud Chromium exposed a disposed registry response. The retry under concurrent checks reached the 540-second deadline after navigation and screenshot timeouts. The full isolated rerun passed all 252 cases in about 436 seconds with zero findings. |

Both browser suites initially failed to launch because the Playwright Chromium binary was missing. They were rerun using the installed Chromium 156. A separate Chromium check reproduced closing a context while its route was reading a registry response. Draining the route handlers before closing the context let the same response finish. The browser assertion thresholds and case lists were preserved.

Early lint failures came from Canvas hook complexity, the Profiler callback's positional signature and a nested branch in the project-deletion fixture. The choice reconciliation was extracted, the callback now unpacks React's tuple, and the fixture holds the later page directly. The first Profiler attempt also used `timeOrigin` on a narrowed page environment type. It now uses the browser performance clock, and both tsrs checks pass. The static-cache test failed when Vite's object config became a function. The production renderer alias moved into a build-only plugin, which preserves the object config. The cache test passed on rerun.

The first broad check used the preinstalled system FFmpeg, later identified as GPL. Subsequent checks used Studio's SHA-256-verified LGPL Linux release, which has neither the `libx264` nor the PNG encoder. The following existing tests could not pass with that binary.

- Media export presets failed when FFmpeg could not recognize options for the unavailable `libx264` encoder. Native media operations stopped at PNG poster output. The native engine fixture reaches for a PNG encoder when it discovers FFmpeg on PATH.
- The three project-render failures cover clip-mix levels, real MP4 and SRT export, and a linked MP4 sound track. Each explicitly requires `libx264`.
- The Craft case-fixtures test could not create its MP4 with `libx264`. The two scripted runner tests ended before the first turn. The supplied `chart.png` fixture generator reproduced the same preparation failure with the LGPL binary because its PNG encoder is disabled.

The remaining broad-check failure was the source startup rollback test, which hit its existing 30-second child startup deadline under concurrent checks. The first broad run passed that test. Running the entire bundle-smoke file in isolation also passed it, without changing the deadline. The two platform skips are existing macOS Seatbelt cases.

Real macOS and Windows are needed to validate packaged Electron behavior and native VideoToolbox and Media Foundation media paths. The macOS Seatbelt tests also need a real Mac. The repository's GitHub Actions runner can verify the reference screenshots and full browser sweep using its pinned Chromium and runner fonts.
