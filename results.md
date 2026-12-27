# First documents: checks on check/first-documents-full at 7f072f7

Base: fix/chat-first-documents 222f555 merged with main 692edc1. Cloud Linux (Ubuntu 24.04, Node 24.24, pnpm 10.33.2), run as root, CI=true.

## Defect and repair (pinned DesignCraft 0.23.0, proven from document.json and the exported PDF)
- Before: frame.create + type.char(24) + type.para(center) saved no size override (12 pt); only the last paragraph was centred.
- After: frame.create with caret:false, then type.char / type.para: size on the whole story, every paragraph centred. Seen with design.create, design.run_command and design.document.edit (real Chromium).
- Test: the DesignCraft case of craft-modules.e2e runs the recipe; it fails when caret:false is removed.

## Workflow steps, in order (exit codes)
tests.yml gates
- pnpm install --frozen-lockfile (ELECTRON_SKIP_BINARY_DOWNLOAD=1): 0
- apt-get install ffmpeg: 0
- pnpm build: 0
- pnpm exec jini-host-checks ci-workflow: 0
- pnpm lint:ox: 0
- pnpm lint:hooks: 0 (45 warnings, 0 new)
- pnpm lint:es: 0 (0 errors, 2 warnings)
- pnpm boundaries: 0
- pnpm typecheck:node: 0
- pnpm typecheck:dom: 0
- pnpm parity: 0
- pnpm i18n-check: 0
- pnpm test: 1. tests 1611, pass 1607, fail 2, skipped 2
- pnpm metrics: 0
- pnpm emit:node: 0
- pnpm emit:dom: 0

tests.yml craft-linux
- pnpm install --frozen-lockfile: 0
- apt-get install bubblewrap: 0 (no AppArmor restriction here, so no profile)
- node development/scripts/craft-launcher.mjs: 0
- cc -O2 -Wall -Wextra -Werror apps/server/tests/linux/adversary.c -o apps/server/dist/craft-adversary: 0
- node --test linux-sandbox.test.ts linux/lockdown.test.ts: 0. tests 20, pass 20

shell-browser.yml
- pnpm install --frozen-lockfile: 0
- playwright-core install --with-deps chromium: NOT RUN (the machine's preinstalled Chromium, same build, was used)
- pnpm build: 0
- pnpm test:shell-browser: 1. tests 5, pass 0, fail 5
- pnpm test:shell-sweep: 0. tests 1, pass 1
- Not run (need GitHub): artifact uploads, renew:shell-pictures, pull request body check.

## Failures. None repaired: each also happens on origin/main on this machine.
1. test, packages/chat-agent/tests/cli-failure.test.ts "Codex usage limits ... preserve the reset time"
   `Resets at Dec 23rd, 2026 [REDACTED:exact_secret]:12 PM.` instead of `3:12 PM.`
   Cause: this machine sets GIT_CONFIG_COUNT=3, and "3" is redacted as a secret. Passes with that variable unset.
2. test, apps/server/tests/chat-opencode.test.ts "... refuses to run even when signed in to SubQ"
   `actual 'signed-in', expected 'signed-out'`
   Cause: a real claude CLI on this machine keeps the first provider scan running, and the refresh joins it. Passes with an 8 s wait before signing out. GitHub's gates passed on main 692edc1.
3. test:shell-browser, all four layouts: `menu-row changed 4.40% / 7.15% / 4.34% / 7.07% of pixels`
   Same percentages on main. The reference pictures are made on GitHub's runner. GitHub's shell-browser passed on main.
   This is not a pass. Extra run with only the picture comparison switched off (not committed): 5/5 pass, 60 pictures differed.

main, same machine: pnpm test 1603 tests, 1599 pass, 2 fail (1 and 2 above), 2 skipped.

## Outside the workflows
- node --test --test-name-pattern=designcraft apps/server/tests/craft-modules.e2e.test.ts: 0. tests 2, pass 2
- AniCraft "New animation" in the built Studio, real Chromium:
  - defaults: saved stage 1280x720 at 24 fps
  - Name Trial, 640x360, 12 fps: saved with exactly those
  - width 9000: blocked by the browser ("Value must be less than or equal to 8192."), nothing created
  - name a/b: "Check these input fields: /name.", nothing created
  - AniCraft has no editor page, so "opens in the editor" could not be tested; the page's Inspect opened both.
