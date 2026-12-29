# Coverage sweep verification

Base commit `a73d8840982367f60c04a947bb7e050fbc9f800d`. Node 24.22.3, pnpm 10.33.2 and tsrs 7.1.0-rc.2.

| Part | Status | Evidence |
| --- | --- | --- |
| 1. Repository checks | Executed, with remaining runner and codec blockers | The [Linux workflow](../../.github/workflows/tests.yml#L39) and [browser workflow](../../.github/workflows/shell-browser.yml#L29) define the current checks. The [earlier report](gates-2026-12-19b.md#L3) belongs to another commit. |
| 2. Coverage by folder | Done | Refreshed the [coverage table](coverage-sweep.md) for all apps, features and packages. |
| 3. Saving and project data | Done | Existing [Canvas save tests](../../apps/studio/tests/canvas-save.test.ts#L48) already cover save order and failure recovery. Added [project creation retry after restart](../../apps/server/tests/project.test.ts#L284). |
| 4. Deleting and approvals | Done | Existing [project deletion](../../apps/server/tests/project.test.ts#L261) covers an unchanged revision. Added [approval for a project that changed](../../apps/server/tests/approval-subjects.test.ts#L126). |
| 5. Secrets | Done | Existing [success response redaction](../../apps/server/tests/policy.test.ts#L55) covers a nested credential. Added [failure response redaction](../../apps/server/tests/policy.test.ts#L163) for both agent reply paths. |
| 6. Installation and checksums | Done | Existing [archive port tests](../../apps/server/tests/installer.test.ts#L128) cover checksum rejection in the installer. Added [managed download rejection over loopback](../../apps/server/tests/installer.test.ts#L138). |
| 7. Job cancellation | Done | The [video contract](../../features/video/testing/index.ts#L23) already covers queued cancellation and shutdown. Added [cancellation at the commit boundary](../../features/video/tests/video.test.ts#L102). |
| 8. Native verification gaps | Done | [Native verification gaps](coverage-sweep-native.md) maps the code to the OS, engine or Actions reference runner needed to verify it. |

## Commands

`pnpm` below refers to the version pinned by the repository. It was invoked through npm in the Cloud checkout. The independent checks ran through their own completion.

| Command | Result |
| --- | --- |
| `git fetch origin` | Passed once run in the repository with a writable Git directory. |
| `pnpm install --frozen-lockfile` with `CI=true` and `ELECTRON_SKIP_BINARY_DOWNLOAD=1` | Passed with pnpm 10.33.2. The environment defaulted to pnpm 11, which rejected its dependency build policy. The repository pin resolved the setup failure. |
| `pnpm build` | Passed, with existing bundle warnings. |
| `pnpm lint:ox` | Passed. |
| `pnpm lint:hooks` | Passed with 42 known warnings and zero new warnings. |
| `pnpm lint:es` | Passed with two existing test-file length warnings. |
| `pnpm boundaries` | Passed. |
| `pnpm typecheck:node` | Passed. |
| `pnpm typecheck:dom` | Passed. |
| `pnpm parity` | Passed. |
| `pnpm i18n-check` | Passed. |
| `pnpm test` | 1,685 passed, 6 failed and 2 skipped out of 1,693. All five new cases passed. The six failures require `libx264`; the two existing skips require macOS. |
| `pnpm metrics` | Passed. |
| `pnpm emit:check` | Passed. It ran `pnpm emit:node` and `pnpm emit:dom` separately, both passing. |
| `pnpm exec jini-host-checks ci-workflow` | Passed. |
| `pnpm jini-first` | Passed. |
| `pnpm deadcode` and `pnpm dupes` | Both completed with their existing diagnostic-only behavior. |
| `pnpm --filter @sanaa/trace-sqlite test` | Passed all 7 tests. |
| `pnpm exec playwright-core install chromium` | The browser CDN returned HTTP 403 for the pinned Chromium download. The browser checks used installed Chromium 156.0.8078.79. |
| `pnpm test:shell-browser` | Four menu-row snapshot failures on the baseline and the retry. Pixel differences were 3.55%, 5.78%, 3.44% and 5.61% against the existing 0.8% threshold. |
| `pnpm test:shell-sweep` | Passed in isolation. All 252 cases across six batches completed without findings. |
| `node --conditions=@sanaa/source --import tsx --test apps/server/tests/browser/craft-editors.e2e.test.ts` | All 36 cases were blocked by the shared sample fixture hook. It requests `libx264` before any engine is installed. |
| `node development/scripts/craft-launcher.mjs` | Passed. |
| `cc -O2 -Wall -Wextra -Werror apps/server/tests/linux/adversary.c -o apps/server/dist/craft-adversary` | Passed. |
| `node --conditions=@sanaa/source --import tsx --test apps/server/tests/linux-sandbox.test.ts apps/server/tests/linux/lockdown.test.ts` | 18 passed and 2 failed. The real staging and cancellation cases could not reach the engine because the runner denied `mount_setattr`. |
| Node V8 test coverage | 1,682 passed, 8 failed and 2 skipped before the LGPL media tools were ready. The [coverage table](coverage-sweep.md) records the counts and scope. |

## Failures and verification limits

- The shell sweep closed a browser context with a registry request handler still running. The test now drains context routes before closing. The first retry reached the existing timeout while other jobs competed for CPU. The isolated retry finished in 328 seconds.
- The visual snapshot baseline differs from the available browser's menu row in all four viewport and theme cases. The pinned browser and reference fonts are needed to distinguish environment differences from a real visual regression. Any visual fix or snapshot renewal needs the reference runner to establish which differences come from Studio.
- Both failing Linux cases reached the same denied mount operation before the fixture could exercise confinement or process cleanup. The gate needs an Ubuntu runner with the stated Bubblewrap prerequisites.
- The workflow installs a [distribution FFmpeg](../../.github/workflows/tests.yml#L34), and the system build in this environment reports `--enable-gpl`. The first browser runs inherited that system path. The final browser and media checks used a separate LGPL 7.1.5 build. Enabling zlib restored PNG encoding and made both scripted-seat cases pass.
- The six remaining root-suite failures share a codec prerequisite. The [export presets](../../apps/server/tests/media-arguments.test.ts#L87) and [native clips](../../apps/server/tests/media.test.ts#L92) checks select the `libx264` path. The three [project render cases](../../apps/server/tests/project-render.test.ts#L166) cover audio levels and timing, MP4 and SRT export with cancellation, and audio from a linked MP4. They require the same encoder. The [Craft case fixture check](../../development/craft-e2e/tests/runner.test.mjs#L77) also needs it to build its video fixtures. The real-editor suite shares that prerequisite through [its sample hook](../../apps/server/tests/browser/samples.ts#L18). The codec tests are blocked by the LGPL-only scope.

tsrs mismatch: none observed with tsrs 7.1.0-rc.2. Type checks and declaration emission used tsrs and the existing build used the repository bundlers.

Jini check: product-only tests. Reviewed the installed gated-mutation, redaction and managed download exports. The checksum case uses the existing Jini download through Studio's release archive adapter.
