# Lower limits validation

Final commit `521649413a1e605ca18d420b549c982aecbaec40` on `fix/remove-invented-limits`. Starting commit `3eba39f3930d62bd57c46bff1818f6886912b1d8`. The same-machine comparison used `origin/main` at `781969bb7679880ea27eb1a8ebdb781d93f62822`.

The requested fetch and branch checkout were verified before edits. The first run used the working checkout. The final checks ran from a clean checkout of the final commit. The runs used Node v24.22.3, pnpm 10.33.2, system Chromium 156.0.8078.79, FFmpeg 7.1.5-0+deb13u1, and bubblewrap 0.12.0.

The application defaults are 2 GiB per video and chat attachment, 8 GiB per chat batch, 4 GiB per finished render, 20,000 characters per chat message, 100 undo steps and 32,000,000 history bytes per document, and 15 minutes per reply.

## Workflow checks

| Step | First run | Final commit |
| --- | --- | --- |
| Node setup and version check | Pass | Pass |
| pnpm setup and version check | Pass | Pass |
| Studio gates `pnpm install --frozen-lockfile` | Pass | Pass |
| FFmpeg APT update and install | Exit 127, 127 | Exit 127, 127 |
| Installed FFmpeg version check | Pass | Pass |
| Studio gates `pnpm build` | Pass | Pass |
| `pnpm exec jini-host-checks ci-workflow` | Pass | Pass |
| `pnpm lint:ox` | Pass | Pass |
| `pnpm lint:hooks` | Pass | Pass |
| `pnpm lint:es` | Pass | Pass |
| `pnpm boundaries` | Pass | Pass |
| `pnpm typecheck:node` | Pass | Pass |
| `pnpm typecheck:dom` | Pass | Pass |
| `pnpm parity` | Pass | Pass |
| `pnpm i18n-check` | Pass | Pass |
| `pnpm test` | Pass | Exit 1 |
| `pnpm metrics` | Pass | Pass |
| `pnpm emit:node` | Pass | Pass |
| `pnpm emit:dom` | Pass | Pass |
| Craft Linux `pnpm install --frozen-lockfile` | Pass | Pass |
| Bubblewrap APT update and install | Exit 127, 127 | Exit 127, 127 |
| Installed Bubblewrap version check | Pass | Pass |
| Conditional AppArmor profile setup | Pass | Pass |
| Build the Craft launcher | Pass | Pass |
| Compile the Craft Linux adversary fixture | Pass | Pass |
| Craft Linux sandbox and lockdown tests | Exit 1 | Exit 1 |
| Shell browser `pnpm install --frozen-lockfile` | Pass | Pass |
| `pnpm exec playwright-core install --with-deps chromium` | Exit 1 | Exit 1 |
| Retry Playwright browser download without system dependency setup | Exit 1 | Exit 1 |
| Shell browser `pnpm build` | Pass | Pass |
| `pnpm test:shell-browser` | Exit 1 | Exit 1 |
| `pnpm test:shell-sweep` | Exit 1 | Pass |
| Archive shell-review locally | Pass | Pass |
| `pnpm renew:shell-pictures` | Pass | Pass |
| Archive renewed shell pictures locally | Pass | Pass |
| `JINI_FIRST_BASE=origin/main node development/scripts/jini-first.mjs` | Pass | Pass |
| GitHub artifact upload actions | Local archives | Local archives |

`pnpm test` first run had 1669 passed, 0 failed, 2 skipped. The final run had 1668 passed, 1 failed, 2 skipped. The two skips in the initial run were the macOS-only Seatbelt cases. The two reported CLI cases were also run directly on the same origin/main checkout.

The APT workflow commands could not start because the machine has no sudo. FFmpeg and Bubblewrap were already installed. The AppArmor condition was false, so the workflow took its normal no-profile path. Playwright system dependency setup could not elevate with su. The browser-only retry received HTTP 403 from the Playwright CDN. The browser suites used the installed Chromium. The GitHub-only artifact publishing actions were represented by local archives.

The final native Craft run had 18 passed, 2 failed, 0 skipped. The same two tests failed on origin/main because Bubblewrap could not call mount_setattr in this environment. Its confinement checks and launcher configuration were kept intact.

The shell-browser menu-row comparisons failed at both widths and in both themes. The final run reported 3.55, 5.78, 3.44, 5.61% pixel differences in test order. The same origin/main run reported 3.55, 5.78, 3.44, 5.61%. The approved snapshots in the pull-request commits were kept intact.

The initial shell sweep hit its 540-second timeout. The final sweep completed in 512.93 s and reported zero findings. Picture renewal then completed and the generated files were archived locally.

The OpenCode case failed in the final full suite and reproduced on origin/main. The refreshed inventory intermittently reported signed-in after the fixture signed out. The separate final CLI retry had 18 passed, 0 failed, 0 skipped. The full-suite result retains its failure.

The Codex usage-limit reset-time case passed in the final full suite and on origin/main.

## Full-size trials

FFmpeg made a 15-second, 640 × 360 H.264/AAC test clip. A valid MP4 free-space box padded copies to 268,435,456 bytes, 2,146,435,072 bytes and 2,148,532,224 bytes. The two larger files sit 1 MiB below and above 2 GiB. Fixtures and application data were disposable.

The real built server used a fresh data directory for each run. Browser uploads used Chromium’s normal file inputs. Server RSS came from /proc status on a 250 ms interval and at the endpoints. Disk figures use allocated blocks in the application data directory and exclude the MP4 fixtures. Each responsiveness check typed and cleared text in an existing field during transfer.

| Import or attachment | Elapsed | Samples | Starting server RSS | Peak server RSS | Peak disk increase | Retained disk increase | Page interaction |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Library, 256 MiB | 4.92 s | 19 | 191.9 MiB | 236.9 MiB | 537,526,272 bytes | 269,090,816 bytes | 859 ms |
| Library, just below 2 GiB | 43.82 s | 170 | 188.4 MiB | 241.3 MiB | 4,293,750,784 bytes | 2,147,311,616 bytes | 99 ms |
| Chat, 256 MiB | 2.87 s | 12 | 197.2 MiB | 245.0 MiB | 268,808,192 bytes | 268,808,192 bytes | 106 ms |
| Chat, just below 2 GiB | 14.52 s | 57 | 196.4 MiB | 252.5 MiB | 2,146,660,352 bytes | 2,146,660,352 bytes | 812 ms |

The imported video played and its time advanced in Chromium. Its Library details showed 640 × 360. The asset probe returned 15 seconds, 30 fps, H.264 video and AAC audio. Chat displayed the attached file and the server’s stored copy matched the selected size. The Library released its staged file after import.

The over-limit pick showed “The file exceeds the 2 GiB limit.” in both places. Library took 119 ms and chat took 40 ms to show the message. Both showed zero upload POSTs and zero new staged files.

Direct HTTP requests with Content-Length were refused after a 65,536-byte prefix. Library and chat returned HTTP 400 and 413, respectively, in 100 and 4 ms, with the same 2 GiB message and zero files left behind.

Direct chunked requests were refused as the byte count crossed the limit. Library and chat returned HTTP 400 and 413, respectively, in 14.03 and 16.56 seconds, with the same 2 GiB message and zero files left behind.

The 1080p transcode of the imported large file took 10.41 s across 35 samples. During this job, the server peaked at 205.4 MiB RSS and the largest FFmpeg child peaked at 290.3 MiB. The output measured 5,250,498 bytes, and peak extra disk allocation was 5,312,512 bytes.

The 2,000-layer Canvas reached 100 undo steps in 16.60 s. Server peak RSS during the edits was 455.6 MiB. The saved document was 411,277 bytes and its journal was 2,293,012 bytes. The first edit took 176 ms, the last took 177 ms, and the median was 144 ms. Peak extra disk allocation during history filling was 11,780,096 bytes.

All 100 undos and 100 redos worked and both ends reported an empty stack in the exhausted direction. The walk took 39.54 s and peaked at 483.7 MiB server RSS. A separate migration trial saved 50-step Canvas and Project journals with origin/main, opened them on the updated server, and undid and redid an entry in each. The original journals were 49,330 and 36,607 bytes respectively. The oversize-snapshot regression tests exercised committed Canvas and Project edits.

## Findings and coverage

Server peaks stayed in roughly the same range for the two file sizes in both paths. Node 24 already supplies a byte-counted queue for the chat request bridge. With a four-millisecond delay added to every attachment disk write in a disposable build, the default bridge peaked at approximately 206 MiB on 128 MiB and 217 MiB on 512 MiB. The shipping code keeps the default queue.

The extra chunked trial exposed a missing Content-Length being converted to NaN. That disabled the size comparison in the first implementation. The corrected staging path checks actual bytes independently of any length hint. The final chunked trial exercised both HTTP routes. An intermediate ESLint run flagged the owner router’s complexity. The final code keeps the length handling in the Library upload handler, and ESLint passed on the final commit.

The transcode used a padded clip, so the result measures importing a file near 2 GiB and processing its 15 seconds of actual video. A high-bitrate source with 2 GiB of encoded frames and a live reply left running for 15 minutes were outside these trials. The exact reply deadline, chat character cap, unchanged Canvas text cap and shared file defaults were verified at the contract boundary.
