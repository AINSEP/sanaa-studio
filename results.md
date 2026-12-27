# Canvas font checks, 2026-12-27

Checked commit: 337ab862d770f6563d7cca30d153c74f2137d113 (branch check/canvas-font-full)
Compared with: origin/main 692edc1b
No repairs: neither failure comes from the branch.

Machine: Ubuntu 24.04, Node 24.24.0, pnpm 10.33.2, apt ffmpeg 6.1.1, bubblewrap 0.9.0, preinstalled Chromium.
Run as an ordinary (non-root) user with CI=true.

## Workflow steps on the checked commit

| Command | Exit | Result |
|---|---|---|
| pnpm install --frozen-lockfile | 0 | |
| pnpm build | 0 | |
| pnpm exec jini-host-checks ci-workflow | 0 | guard ok |
| pnpm lint:ox | 0 | 0 warnings, 0 errors, 1163 files |
| pnpm lint:hooks | 0 | 43 known warnings, 0 new (main: 45) |
| pnpm lint:es | 0 | 0 errors, 2 max-lines warnings (main also has 2) |
| pnpm boundaries | 0 | passed |
| pnpm typecheck:node | 0 | |
| pnpm typecheck:dom | 0 | |
| pnpm parity | 0 | 125 operations, 240 marked controls |
| pnpm i18n-check | 0 | 812 labels |
| pnpm test | 1 | 1617 tests: 1614 pass, 1 fail, 2 skipped (failure 1) |
| pnpm metrics | 0 | |
| pnpm emit:node | 0 | |
| pnpm emit:dom | 0 | |
| launcher build (craft-launcher.mjs, cc adversary.c) | 0 | |
| node ... --test linux-sandbox.test.ts linux/lockdown.test.ts | 0 | 20 pass, 0 fail, 0 skipped |
| pnpm test:shell-browser | 1 | 5 tests, 5 fail (failure 2) |
| pnpm test:shell-sweep | 0 | 1 pass |

The 2 skipped tests need macOS Seatbelt. They did not run here.

## Failure 1: pnpm test (same on main: 1603 tests, 1600 pass, 1 fail)

    opencode with Full CLI access off refuses to run even when signed in to SubQ
    AssertionError: actual 'signed-in', expected 'signed-out'  (apps/server/tests/chat-opencode.test.ts:46)

Cause: this machine. It has a real `claude` CLI installed. With that program hidden, the single test passes on
both trees. The likely mechanism, not proven: probing the real CLI slows the provider scan, so a forced refresh
takes an answer from a scan that began before the test signed out. Worth a look in
packages/chat-agent/src/inventory.ts if it shows up on an owner machine.
Full `pnpm test` again on the checked commit with that CLI hidden: exit 0, 1617 tests, 1615 pass, 0 fail, 2 skipped.

## Failure 2: pnpm test:shell-browser (same on main, same percentages)

    light-1440 menu-row changed 4.40% of pixels
    light-900  menu-row changed 7.15% of pixels
    dark-1440  menu-row changed 4.34% of pixels
    dark-900   menu-row changed 7.07% of pixels

Cause: this machine draws the menu row differently from the GitHub runner the committed pictures came from
(GitHub's shell-browser run of main 692edc1b passed). Each case stops at this picture.
Extra comparison, in throwaway copies, nothing committed: pictures taken from main on this machine, then
test:shell-browser run on the branch against them: exit 0, 5 pass, 0 fail (main against its own: 5 pass).
This does not replace a run against the committed pictures on GitHub.

## Sketch editor in the built Studio, real Chromium: 13 of 13 pass

Artboard 1280x720 with two shapes and a text layer. Script was temporary and is not committed.
- shown and fitted on first opening, after switching to the Konva editor and back, and after reload
- opening changed no layer and left the camera at fit
- draw, move, zoom, pan: each saved; layers, camera and picture the same after reload
- no page errors

## Seen, not changed (not a check failure, not introduced by this branch)

In the sketch editor, wrapped text that runs below its layer box is cut off: a layer reading
"Sketch check AVATAR" showed only "Sketch check". The per-layer picture in renderLayerSvg
(features/canvas/src/svg.ts) has the size of the layer box; main has the same viewBox.

## Not run

Uploads, the pull request body check and renew:shell-pictures as a workflow step (need GitHub).
`playwright-core install --with-deps chromium`: the preinstalled Chromium was used instead.
The `apt-get install` steps were run before the checks, not between install and build.
