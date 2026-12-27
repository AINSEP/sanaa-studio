# Checks for PR #244 (FFmpeg in the desktop apps)

Checked commit: 1a7f82e83452a9aefd3fd97a7a4a2b85bd7a9799. Compared with origin/main 692edc1b on the same machine.
Result: no fault of the branch found. No repairs, so no check/ branch.

Machine: Ubuntu 24.04, Node 24.24.0, pnpm 10.33.2, apt FFmpeg 6.1.1 and Bubblewrap, non-root user, CI=true.
Each CI job ran in its own fresh clone. Chromium 1243 (the revision playwright-core 1.63.0 pins) was preinstalled,
so only its system libraries were installed (`playwright-core install-deps chromium`), with no browser download.

## Job gates
| command | exit | counts |
|---|---|---|
| pnpm install --frozen-lockfile (ELECTRON_SKIP_BINARY_DOWNLOAD=1) | 0 | |
| pnpm build | 0 | |
| pnpm exec jini-host-checks ci-workflow | 0 | |
| pnpm lint:ox | 0 | |
| pnpm lint:hooks | 0 | 45 known warnings, 0 new |
| pnpm lint:es | 0 | 0 errors, 2 warnings |
| pnpm boundaries | 0 | |
| pnpm typecheck:node | 0 | |
| pnpm typecheck:dom | 0 | |
| pnpm parity | 0 | 125 operations, 240 controls |
| pnpm i18n-check | 0 | 812 labels |
| pnpm test | 1 | 1606 tests, 1602 pass, 2 fail, 2 skipped |
| pnpm metrics | 0 | |
| pnpm emit:node | 0 | |
| pnpm emit:dom | 0 | |

## Job craft-linux
| command | exit | counts |
|---|---|---|
| pnpm install --frozen-lockfile | 0 | |
| node development/scripts/craft-launcher.mjs | 0 | |
| cc -O2 -Wall -Wextra -Werror apps/server/tests/linux/adversary.c | 0 | |
| node --test linux-sandbox.test.ts linux/lockdown.test.ts | 0 | 20 tests, 20 pass |

## Job shell-browser
| command | exit | counts |
|---|---|---|
| pnpm install --frozen-lockfile | 0 | |
| pnpm build | 0 | |
| pnpm test:shell-browser | 1 | 5 tests, 0 pass, 5 fail |
| pnpm test:shell-sweep | 0 | 1 test, 1 pass |

## Failures (all three also happen on main here)
1. pnpm test, apps/server/tests/chat-opencode.test.ts, "opencode with Full CLI access off refuses to run even when
   signed in to SubQ": `actual 'signed-in', expected 'signed-out'`. Same on main, also with a bare environment.
   GitHub's gates job passed on main 692edc1b, so this is this machine. Cause not established.
2. pnpm test, packages/chat-agent/tests/cli-failure.test.ts, "Codex usage limits in structured errors preserve the
   reset time": `Resets at Dec 23rd, 2026 [REDACTED:exact_secret]:12 PM.` instead of `3:12 PM`. This machine sets
   GIT_CONFIG_COUNT=3 and the redactor hides that value. With it unset the file passes 13/13 on main and the branch.
   pnpm test on main: exit 1, 1603 tests, 1599 pass, the same 2 fail, 2 skipped.
3. pnpm test:shell-browser: `menu-row changed` 4.40% (light 1440), 7.15% (light 900), 4.34% (dark 1440),
   7.07% (dark 900), identical on main; the fifth failure is the enclosing suite. Each layout stops at its first
   differing picture, so as an extra check (nothing committed) reference pictures were taken from main on this
   machine and the branch run against them: exit 0, 5/5 pass.

## Real published release (ffmpeg-9.1-sanaa.2, linux-x64)
- Built server, no FFmpeg on PATH: status not ready, install through media.ffmpeg.install, ready from the package
  (encode and proxy reported unavailable), import of a VP9/Opus clip, probe, still frame, MP4 trim refused with the
  libx264 message. All as expected.
- Installer given a flipped byte, a short file or an HTML page: each refused on SHA-256, nothing left behind.
  A binary changed after install is no longer used.
- Desktop staging (stageFfmpeg): binaries, licences and three source archives staged; a damaged download refused.

## Not run
- Packaged desktop apps (built on GitHub, not here). Uploads, PR body check, renew:shell-pictures as a CI step.
- GitHub shows gates, craft-linux and shell-browser as skipped on this commit; its four desktop package jobs
  show success.

## Could-break notes, not repaired
- The installer's tar finds gzip through PATH: with a completely empty PATH, extraction fails (seen in a trial).
- The new download has no size cap (curl had 256 MiB); the SHA-256 check still applies.
