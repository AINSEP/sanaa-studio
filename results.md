# Canvas wrap: pictures and every check

Run on 2026-12-26 (Linux cloud machine, Node 24.24.0, pnpm 10.33.2, Chromium from playwright-core 1.63.0, running as root).

**Last commit checked:** `d80f1f9fdd255d7457492da850af1d855a3e18a7` on `check/canvas-font-wrap`.

| Commit | What it repairs |
|---|---|
| 7a340df | `lint:es` failed on 4be3543 (`wrapLine` complexity 15, nesting 4) |
| e47b456 | The sketch editor hid lines outside a text layer's box |
| d80f1f9 | `lint:ox` failed on e47b456 (control character in a regular expression) |

## Checks on d80f1f9

| Command | Exit | Counts / last lines |
|---|---|---|
| `ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install --frozen-lockfile` | 0 | |
| `sudo apt-get update; sudo apt-get install -y ffmpeg` | 0 | |
| `pnpm build` | 0 | |
| `pnpm exec jini-host-checks ci-workflow` | 0 | |
| `pnpm lint:ox` | 0 | |
| `pnpm lint:hooks` | 0 | |
| `pnpm lint:es` | 0 | 0 errors, 2 max-lines warnings in test files |
| `pnpm boundaries` | 0 | |
| `pnpm typecheck:node` | 0 | |
| `pnpm typecheck:dom` | 0 | |
| `pnpm parity` | 0 | |
| `pnpm i18n-check` | 0 | |
| `pnpm test` | **1** | 1622 tests, 1618 pass, 2 fail, 2 skipped (macOS Seatbelt) |
| `pnpm metrics` | 0 | |
| `pnpm emit:node` | 0 | |
| `pnpm emit:dom` | 0 | |
| `sudo apt-get install -y bubblewrap` | 0 | AppArmor user-namespace restriction not on |
| `node development/scripts/craft-launcher.mjs` | 0 | |
| `cc -O2 -Wall -Wextra -Werror apps/server/tests/linux/adversary.c -o apps/server/dist/craft-adversary` | 0 | |
| `node --conditions=@sanaa/source --import tsx --test apps/server/tests/linux-sandbox.test.ts apps/server/tests/linux/lockdown.test.ts` | 0 | 20 tests, 20 pass |
| `pnpm build` (shell job) | 0 | |
| `pnpm test:shell-browser` | **1** | 5 tests, 0 pass, 5 fail |
| `pnpm test:shell-sweep` | 0 | 1 test, 1 pass |

## Failures, all also on main (692edc1) on this machine

1. `chat-opencode.test.ts` "Full CLI access off refuses to run even when signed in to SubQ": `'signed-in' !== 'signed-out'`. Fails the same way with a clean environment and an empty HOME. Cause not found.
2. `cli-failure.test.ts` "Codex usage limits ... preserve the reset time": `Resets at Dec 23rd, 2026 [REDACTED:exact_secret]:12 PM.` instead of `3:12 PM`. Cause is this machine: with `GIT_CONFIG_COUNT=3` unset the test passes; the "3" is redacted as a secret.
3. `shell-browser`: `light-1440 menu-row changed 4.40% of pixels`, `light-900 ... 7.15%`, `dark-1440 ... 4.34%`, `dark-900 ... 7.07%`. Identical percentages on main. Each layout stops at this picture, so its later steps did **not** run here. No reference pictures were renewed.

## Left out or done differently

- `pnpm exec playwright-core install --with-deps chromium` was not run: this environment forbids it. Its preinstalled Chromium matches playwright-core 1.63.0.
- Uploads, the pull request body check and `renew:shell-pictures` need GitHub.

## Pictures and behaviour (see `pictures/`)

- On 4be3543, chosen-font lines break in the same places in the design editor, SVG and PNG (the editor's path data is found unchanged in the SVG). The sketch editor broke them the same way but cut off what was outside the box.
- No chosen font: design editor, sketch editor, SVG and PNG are identical pixel for pixel to 337ab862.
- Resize by hand: breaks follow; 0 frames in the default typeface; one outline request per chosen-font layer, then none in 5 s. Undo restores bounds and outline. Server restart: same document and outline.
- **There is no property field for a box's width or height** (Transform has X, Y, anchor, rotation). Resizing by property field could not be tested.
- Sketch repair: saved layers match and the selection canvas is pixel-identical before and after, when selected, moved, rotated, undone and after hand edits. In the sketch editor text layers are locked, so a hand drag changes nothing, before or after. Move, resize and rotate by hand were done in the design editor; both builds saved the same values (to about 13 decimals).
- After the repair, sketch pictures that needed extra room can sit up to 1 px differently. Latin text that fits its box is unchanged.

## Seen, not changed

- A chosen font without a script's letters draws nothing for them (also on main).
- The design editor's selection frame covers overflowing lines, not only the box.
- The sketch editor logs `atob` errors while loading text pictures, before and after.
