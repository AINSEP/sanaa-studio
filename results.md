# Limit removal merged with main: results

Fix branch `fix/remove-invented-limits`, final commit `d29fe2f`, with `origin/main` at `781969b` merged in. Two real merge commits: `07709b3` (main at `53f95ba`) and `d29fe2f` (main moved during the run: LightCraft 0.24.0).

## Conflicts, one line each

| File | How it was settled |
| --- | --- |
| apps/server/src/adapters/canvas/renderer.ts | Main's default-typeface line outlining and text budget, with the branch's `unlimited` option (Studio's own SVG only), picture size and 16,384 px limit; budget default is twice the branch's outline limit |
| apps/server/src/adapters/media/arguments.ts | Main's Windows/Linux encoder table, with the branch's one decoder thread per input above 8 |
| apps/studio/src/pages/canvas-fonts.ts | Main's wrapped outlines with a width per box, with the branch's 120,000,000 total |
| features/anicraft/STATUS.md | Main's new `anim.create` row; no step count |
| features/anicraft/src/tools.ts | Main's wording (points to `anim.create`); "8 steps" and "8 active jobs" removed |
| features/canvas/tests/canvas.test.ts | Both sides' tests and imports kept |
| features/chat/src/service.ts | Branch's one reply per conversation, with main's "not attached to this message" refusal, given while any reply runs; the message also says an earlier file is "no longer available" |
| features/chat/tests/service.test.ts | Both tests kept, unchanged |
| features/designcraft/src/tools.ts | Main's wording (points to `design.create`); old counts removed |
| features/fonts/src/tools.ts | Main's optional `width`, with the branch's 100,000 characters |
| packages/contracts/src/fonts.ts | Main's `textOutline` shape, with the branch's 60,000,000 outline and 256 MiB font limits |
| packages/craft/src/document-tools.ts | Main's edit hint and refusal text; no step count |
| packages/font-engines/src/outline.ts | Main's wrapping and missing letters, with the branch's outline limit |

Second merge (`d29fe2f`):

| File | How it was settled |
| --- | --- |
| features/lightcraft/STATUS.md | Main's 0.24.0 line, with no step count |
| features/lightcraft/tests/contracts.test.ts | Main's 0.24.0 catalog import, without `maxSteps`, which the branch removed |

## Wrong together although merged without a conflict

- `anim.create` used `maxSteps`, a name the branch removed. Its step cap is gone.
- `design.create` still capped steps at 8 and pages at 256. Both now follow the branch (no step count; 10,000 pages, the branch's PDF page figure). Whether the engine itself takes that many pages was not tried.
- Main's `anim.create` contract test asserted the 8-step cap. That one assertion now checks that 9 steps are accepted and that steps past the parameter budget are refused.
- Seven tool descriptions still said a job fails past 8 steps, and several STATUS files still said "eight steps". These were stale on the branch itself.
- Left as main has them: `anim.create` width and height up to 8192 and 120 frames per second (engine settings; the earlier table keeps module-tool encoder sizes at 8192). **Owner's call** if the frame rate should follow the project's 1,000.

## Long text with main's wrapping and missing letters

DejaVu Sans, 100,000 characters: wrapping takes under 1.4 s and outlining 1.6 to 2.3 s. Ordinary words outline to 40.7 million characters and newline-heavy text to 47.3 million, inside the 60 million limit. A single unbroken 100,000-character word is refused ("Shorten the text layer"); it is refused without wrapping too. The sketch editor's overflow measurement takes 1.3 s and about 200 MB of heap for such a layer.

## Repairs

| Commit | What | What was found |
| --- | --- | --- |
| `b40080b` | `createTurns` refuses an already aborted call | Confirmed: the new test fails without the line |
| `d3f43cd` | An executor is held from `get`, released once | `enterWith` did **not** leak where it was called, after an `await` (turns started one after another, and after one ended, each saw only their own). Called before any `await` it does reach the caller, so `run` replaced it. Two test stand-ins follow the new `get`/`bind` shape; no assertion changed |
| `ec2a540` | A shared stream whose page left before it opened is not kept | The only fault found in the shared stream |
| `0ab6f8a` | Test only, approval rules unchanged | 60 cards of each kind: each lasts through its own two minutes and no longer; an agent's answer or re-send approves nothing; an approval approves one card, once |

About approvals: an expired card's held copy is dropped the next time cards are listed, answered or made, not at the instant it expires. A card the owner approved but the agent never re-sent keeps its held copy until Studio closes. Both behaved so before this branch; with no card limit nothing now bounds how many there are.

### Shared reply stream, how it was checked

Built server, Chromium, a stand-in live CLI:
- two chats replied at once, the second over the shared stream; stopping it ended only its CLI process and the first went on;
- a reload with a direct and a shared reply running left both "canceled", and no CLI process alive;
- SIGTERM with a direct and a shared reply streaming: the server exited in about 100 ms, no CLI process left, nothing logged.

The browser trials above and below were repeated on the built `d29fe2f` with the same results. Pictures are in `pictures/`; the exports of the 100,000-character layer (5.5 MB PNG, 48 MB SVG) are not included.

## Wrapped text in the default font

The short artboard breaks the same way in both editors, the PNG and the SVG. In the PNG only, the line holding two Chinese characters (kept as live text) runs about 12 px past its box: this machine has no installed Arimo, so the renderer substitutes a wider font. The PNG is byte-identical on `main`.

The sketch editor logs `InvalidCharacterError ... atob` for text layers, though they draw. `main` logs the same.

## Checks on `d29fe2f`

Every step of `tests.yml` (gates, craft-linux) and `shell-browser.yml`, in order, Linux, Node 24.24.0, none chained.

| Step | Exit | Counts |
| --- | --- | --- |
| pnpm install --frozen-lockfile (gates) | 0 |  |
| apt-get update and install ffmpeg | 0 |  |
| pnpm build | 0 |  |
| jini-host-checks ci-workflow | 0 |  |
| lint:ox | 0 |  |
| lint:hooks | 0 | 43 warnings, 0 new |
| lint:es | 0 | 0 errors, 2 file-length warnings in test files |
| boundaries | 0 |  |
| typecheck:node | 0 |  |
| typecheck:dom | 0 |  |
| parity | 0 | 126 operations, 242 controls |
| i18n-check | 0 | 817 labels |
| test | 1 | 1661 tests: 1657 passed, 2 failed, 2 skipped (need macOS) |
| metrics | 0 |  |
| emit:node | 0 |  |
| emit:dom | 0 |  |
| pnpm install (craft-linux) | 0 |  |
| apt-get install bubblewrap | 0 | no AppArmor restriction here, so no profile was needed |
| craft launcher and adversary build | 0 |  |
| craft-linux tests | 0 | 20 of 20 |
| pnpm install (shell-browser) | 0 |  |
| pnpm build (shell-browser) | 0 |  |
| test:shell-browser | 1 | 5 tests, 5 failed (4 layouts and their parent) |
| test:shell-sweep | 0 | 1 of 1 |

### The two failing steps fail the same way on `origin/main` (`781969b`, run here in a separate worktree)

| Check | Branch | main |
| --- | --- | --- |
| test | 1661 tests, 2 failed | 1647 tests, 2 failed |
| test:shell-browser, menu row changed | dark 1440 4.34%, dark 900 7.07%, light 1440 4.40%, light 900 7.15% | the same four numbers |

The two tests, on both: "opencode with Full CLI access off refuses to run even when signed in to SubQ" and "Codex usage limits in structured errors preserve the reset time". Left alone.

## Not run or not tried

- `pnpm exec playwright-core install --with-deps chromium`: this machine forbids it; its preinstalled Chromium was used.
- The two tests that need macOS (skipped), and anything else needing macOS or Windows: VideoToolbox, Media Foundation, the desktop app. Main's encoder choice with the decoder-thread flag was checked by the unit tests only.
- Uploads, the pull request body check and `renew:shell-pictures` (GitHub only).
- No real CLI, account or engine download was used.
