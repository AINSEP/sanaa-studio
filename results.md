# Chat streams through Jini's event channel: results

Branch `fix/remove-invented-limits`, final commit `3eba39f` (on top of `d29fe2f`). `origin/main` was `781969b`
and is contained in the branch, so no merge was needed.

## What changed
- Both chat streams (a reply's own response and the shared one) go through `createSseChannel`
  (`@jini-ai/http-kit` 0.7.56).
- One Sanaa port and one adapter serve job events and chat: `ports/event-channel.ts` and
  `adapters/jini/event-channel.ts` (renamed from the job-only files; `send` takes an optional event name).
  Job events keep their 60 s deadline and 8-event queue. Chat has no deadline.
- The page's shared-stream `Response` carries that connection's real headers. No Jini client piece shares one
  connection between replies (searched the installed `@jini-ai/*` packages' exports, READMEs and code), so the
  sharing stays in Studio.
- Event bytes are unchanged: the new byte tests pass against the old server code too, apart from the header.
- Headers are now `text/event-stream; charset=utf-8`, `no-cache, no-transform` (was `no-store`) and `keep-alive`.
  The page does not check them, the desktop proxy passes the response through, and job events already send these.
- New tests: exact bytes of a reply's stream; the shared stream carrying two replies; a slow reader on each kind
  of stream (history plus live events); closing a stream stops only its own unfinished replies; the page keeps the
  shared connection's headers. No existing test was changed.

## How the queue size was chosen
`maxQueuedEvents` for chat is `Number.MAX_SAFE_INTEGER`.
- A run holds at most 200,000 events (`features/chat/src/run.ts`), plus one ending frame. A page that reads slowly,
  or attaches late to a long history, can have all 200,001 waiting on a reply's own stream.
- The shared stream carries any number of replies (conversations are not limited), so it has no finite bound, and a
  smaller number could drop a healthy page.
- What bounds memory is still each run's event and size limits, as before.
- With Jini's default of 1,000, both slow-reader tests fail.

## Needed from Jini (not built here, nothing posted)
`@jini-ai/http-kit` `createSseChannel` removes queued events with `Array.shift`, so draining a very large backlog is
quadratic. Spec: "createSseChannel: dequeue in O(1) (head index or ring buffer)".

Measured here, time to drain one backlog (old plain `res.write` in brackets), longest event-loop stall:

| waiting events | time | longest stall |
| --- | --- | --- |
| 20,000 | 0.15 s (0.02 s) | 92 ms |
| 50,000 | 2.2 s (0.04 s) | 0.9 s |
| 100,000 | 4.3 s (0.07 s) | 0.9 s |
| 200,000 | 18 s (0.17 s) | 2.1 s |

This is slower than before only when a backlog is very large. Studio attaches right after a send, so it needs a page
that falls tens of thousands of events behind. Decide whether that is acceptable before merging.

## Checks on `3eba39f`
Node 24, Linux, run as root. `ffmpeg` and `bubblewrap` installed with apt.

| step | exit | counts / note |
| --- | --- | --- |
| jini-first (`JINI_FIRST_BASE=origin/main`) | 0 | no findings |
| pnpm install --frozen-lockfile | 0 | |
| pnpm build | 0 | |
| jini-host-checks ci-workflow | 0 | |
| lint:ox | 0 | |
| lint:hooks | 0 | |
| lint:es | 0 | |
| boundaries | 0 | |
| typecheck:node | 0 | |
| typecheck:dom | 0 | |
| parity | 0 | |
| i18n-check | 0 | |
| pnpm test | **1** | 1667 tests: 1663 pass, 2 fail, 2 skipped |
| metrics | 0 | |
| emit:node | 0 | |
| emit:dom | 0 | |
| craft-linux: launcher and adversary build | 0 | |
| craft-linux: sandbox tests | 0 | 20 of 20 |
| shell-browser: pnpm build | 0 | |
| test:shell-browser | **1** | 4 layouts fail at `menu-row` |
| test:shell-sweep | 0 | 1 of 1 |

The same steps on `origin/main` in a separate worktree gave the same exit codes.
- `pnpm test` on main: 1647 tests, 1643 pass, 2 fail, 2 skipped. Same two names on both: "opencode with Full CLI
  access off refuses to run even when signed in to SubQ" and "Codex usage limits in structured errors preserve the
  reset time".
- `test:shell-browser` on both: light-1440 4.40%, light-900 7.15%, dark-1440 4.34%, dark-900 7.07% (`menu-row`).
- That test stops a layout at its first differing picture, so the later ones are not compared. As a diagnostic only
  (temporary local edit, not committed) I made it log every difference and ran both: all 60 pictures differ on this
  machine, chat ones included, with identical percentages on the branch and on main. So the branch changes none of
  them here; it does not show that they match the committed pictures.

## Browser trial (built app, stand-in CLI)
All checks passed (pictures in `pictures/`):
- two conversations replied at once, the second over the shared stream;
- stopping one ended its CLI process and the other went on;
- reload while both replied: no CLI process left;
- SIGTERM while both replied: server exited with code 0 in 62 ms, no CLI process left.

The browser logged dropped-connection errors at reload and shutdown, as expected.

## Not run or not tested
- GitHub-only steps: uploads, the pull request body check, `renew:shell-pictures`.
- `playwright-core install`: the matching Chromium was already on the machine.
- The desktop app (Electron binary skipped, as in CI) and a real CLI or model.
- The trial did not slow the browser's reading or run a 50-minute reply; slow reading is covered by server tests.
- Pull request 254's description was not read or edited; check that it has a `Jini check:` line.
