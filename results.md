# SoundCraft level and LightCraft exposure: results

Checked commit: `42a00d9` on `fix/mono-level-and-exposure` (from `origin/main` 692edc1).
Machine: Linux x86-64 cloud container, Node 24.24.0, pnpm 10.33.2, running as root. Levels are FFmpeg `astats`, in dBFS.

## A. SoundCraft 0.21.0: mono sounds came out 3 dB quieter, as two channels

**Cause.** The engine's main output is stereo and its pan law is constant power, -3 dB at centre
(`storytold/soundcraft` v0.21.0: `crates/dsp/src/pan.rs:8`, default at `crates/mix/src/lib.rs:182`). A mono track panned
centre gets -3 dB on each side. No command sets the law, `setup.main_format` refuses mono, and `file.bounce_mix` can
only fold down to stereo. Studio bounced that main mix (`apps/server/src/adapters/soundcraft/engine.ts`).

**Repair.** Engine commands only, in `apps/server/src/adapters/soundcraft/mono.ts`. For one centred mono track of mono
sound, the job adds a mono bus, sends the track's output and a 0 dB send to it, both panned hard left (-6 dB each, so
unity together), and bounces that bus. It does not add a fixed gain and does not depend on the pan law's value.
Widening the track to stereo also gave the right level; it was not used because it changes the track.

Input: mono sine, peak -12.04, RMS -15.05.

| Job | Before (channels, peak / RMS) | After |
| --- | --- | --- |
| export | 2, -15.04 / -18.05 | 1, -12.04 / -15.05 |
| trim to 2 s | 2, -15.04 / -18.05 | 1, -12.04 / -15.05 |
| `db: -6` | 2, -21.04 / -24.05 | 1, -18.04 / -21.05 |
| `delta_db: -10` | 2, -25.04 / -28.05 | 1, -22.04 / -25.05 |
| fade out 12000 samples | 2, -15.04 / -18.24 | 1, -12.04 / -15.24 |

Stereo input (L -12.04 / -15.05, R -18.06 / -21.07), identical before and after:

| Job | L peak / RMS | R peak / RMS |
| --- | --- | --- |
| export, trim | -12.04 / -15.05 | -18.06 / -21.07 |
| `db: -6` | -18.04 / -21.05 | -24.06 / -27.07 |
| `delta_db: -10` | -22.04 / -25.05 | -28.06 / -31.07 |
| fade out | -12.04 / -15.24 | -18.06 / -21.26 |

Other cases after the repair:

| Case | Channels | Peak / RMS |
| --- | --- | --- |
| mono near full scale (-0.06 / -3.07), export | 1 | -0.06 / -3.07 |
| the same, `db: +6` (clips, as a stereo file does) | 1 | 0.00 / -1.08 |
| FLAC; AIFF 16-bit; 32-bit float range | 1 | -12.04 / -15.05 |
| `normalize` | 1 | -0.10 / -3.11 |
| EQ insert +6 dB at the tone | 1 | -6.04 / -9.09 |
| reverb insert | 1 | -12.87 / -16.96 |
| auto-pan insert (no effect on a mono track) | 1 | -12.04 / -15.05 |
| volume automation -6 dB | 1 | -18.04 / -21.05 |
| track panned hard left, left alone | 2 | L -12.04 / -15.05, R silent |
| track duplicated (two tracks), left alone | 2 | -9.02 / -12.03 |
| `fold_down: stereo` asked for, left alone | 2 | -15.04 / -18.05 |

**Limits.**
- A mono sound that is panned, sent, mixed with other tracks or bounced with `fold_down` still gets the engine's pan law.
- The SoundCraft editor page's own Bounce Mix is the engine's web build and still applies it (read from the source, not measured).
- Raising a loud mono sound past full scale now clips. Before, the 3 dB loss hid that. Stereo already clipped.
- A mono video as the source could not be run: Studio's FFmpeg extraction failed here, the same way on `origin/main`.

## B. LightCraft 0.23.0: strong colours turn pale when a picture is brightened

**Cause.** The engine's design. Where exposure pushes a channel past full scale it blends the pixel toward a grey of the
same luminance until it fits, instead of clipping the channel: at the tone map in linear Rec.2020
(`storytold/lightcraft` v0.23.0: `crates/pipeline/src/finish.rs:928-932`), then at the sRGB output
(`finish.rs:761`, `gamut_map_to` in `craft-libs` `crates/develop/src/finish.rs:134`). Its crate overview lists both
(`crates/pipeline/src/lib.rs:7,12`). The arithmetic reproduces the measured values (green at +0.1 gives 118).

**Not Studio.** `light.apply` sends only the values asked for. The engine run directly gave byte-identical pictures
(bars and flowers at 0, +0.1, +0.5, +1). Export with no change, and Exposure 0, leave every measured pixel unchanged.

**No setting avoids it without harm.** At +0.1 on the bars: HDR editing gave the same pixels; `lc.vivid` and `lc.color`
stay pale. Merging an older `process` version did not take, so older processes are untested. `lc.neutral` lessens it
(yellow 247,248,71) but dulls every picture at Exposure 0 (flower yellow 227,198,9 becomes 213,188,56; mean chroma 80
becomes 68), so Studio does not switch it on. Negative Highlights darkens the whole colour (yellow 157,157,0).

**Change.** None to the picture. The tool descriptions promise nothing about colour, so they are unchanged.
`features/lightcraft/STATUS.md` records the behaviour.

Pictures are synthetic, made for this check (colour bars, flowers, market stall, lagoon); none are pushed.
Values before and after are the same, since nothing changed. "No change" equals Exposure 0 and the source.

| Sample (RGB) | 0 | +0.1 | +0.5 | +1 |
| --- | --- | --- | --- | --- |
| bars yellow | 255,255,0 | 255,255,246 | 255,255,255 | 255,255,255 |
| bars cyan | 0,255,255 | 141,255,255 | 255,255,255 | 255,255,255 |
| bars green | 0,255,0 | 118,255,118 | 255,255,255 | 255,255,255 |
| bars magenta | 255,0,255 | 255,47,255 | 255,113,255 | 255,169,255 |
| bars red | 255,0,0 | 255,38,38 | 255,94,94 | 255,142,142 |
| bars blue | 0,0,255 | 17,17,255 | 50,50,255 | 79,79,255 |
| flowers yellow | 227,198,9 | 234,204,9 | 255,231,135 | 255,255,255 |
| flowers red | 207,19,31 | 213,20,33 | 241,24,39 | 255,79,85 |
| flowers orange | 225,110,2 | 232,114,2 | 255,134,51 | 255,176,146 |
| market yellow | 210,172,1 | 216,177,2 | 243,200,18 | 255,237,194 |
| market orange | 210,108,9 | 216,112,10 | 244,128,19 | 255,163,114 |
| lagoon turquoise | 2,197,182 | 2,203,188 | 3,230,212 | 149,252,243 |
| lagoon sky | 145,175,232 | 150,180,239 | 179,204,255 | 230,237,255 |

White stayed 255 and black 0 at every step.

## Engine faults, to send to the makers

1. **SoundCraft 0.21.0, no mono output path at unity.** A mono track panned centre loses 3 dB in every bounce and is
   written as stereo. There is no command for the pan law, no mono main output and no mono option on `file.bounce_mix`.
   To reproduce: import a mono WAV into a new session and run `file.bounce_mix`.
2. **SoundCraft 0.21.0, centred mono into a mono bus also loses 3 dB.** A mono destination is the stereo routing summed
   at -6 dB (`crates/mix/src/pan.rs:75-81`), so a mono track routed to a mono bus and bounced from it is 3 dB down.
3. **LightCraft 0.23.0, small exposure rises bleach saturated colours.** Exposure +0.1 turns (255,255,0) into
   (255,255,246) and (0,255,0) into (118,255,118). This looks intentional (luminance-preserving highlight and gamut
   mapping); a choice to clip per channel, or to hold saturation, for rendered sources would avoid it.

## Checks on 42a00d9

Run in a clean worktree with `CI=true`, every step even after a failure.

| Check | Exit | Counts |
| --- | --- | --- |
| gates: pnpm install --frozen-lockfile | 0 | |
| gates: apt-get install ffmpeg | 0 | |
| gates: pnpm build | 0 | |
| gates: jini-host-checks ci-workflow | 0 | ok |
| gates: lint:ox | 0 | |
| gates: lint:hooks | 0 | 45 warnings, 0 new |
| gates: lint:es | 0 | 0 errors, 2 warnings (file length, in files not changed here) |
| gates: boundaries | 0 | |
| gates: typecheck:node | 0 | |
| gates: typecheck:dom | 0 | |
| gates: parity | 0 | 125 operations, 240 marked controls |
| gates: i18n-check | 0 | 812 labels |
| gates: test | **1** | 1608 tests: 1604 pass, 2 fail, 2 skipped (macOS only) |
| gates: metrics | 0 | |
| gates: emit:node | 0 | |
| gates: emit:dom | 0 | |
| craft-linux: install | 0 | |
| craft-linux: Bubblewrap | 0 | |
| craft-linux: launcher and adversary | 0 | |
| craft-linux: sandbox tests | 0 | 20 of 20 |
| shell-browser: install | 0 | |
| shell-browser: playwright-core install --with-deps chromium | not run | the pinned Chromium revision (1243) was already installed |
| shell-browser: build | 0 | |
| shell-browser: test:shell-browser | **1** | 5 tests: 0 pass, 5 fail (4 cases and their parent) |
| shell-browser: test:shell-sweep | 0 | 1 of 1 |

Left out as needing GitHub: artifact uploads, the pull request body check and `renew:shell-pictures`.

**Failures, all the same on `origin/main` here, and left alone** (main: 1603 tests, 1599 pass, 2 fail, 2 skipped):
- `apps/server/tests/chat-opencode.test.ts`, "opencode with Full CLI access off refuses to run even when signed in to SubQ": got `signed-in`, expected `signed-out`.
- `packages/chat-agent/tests/cli-failure.test.ts`, "Codex usage limits in structured errors preserve the reset time": the `3` of the time was redacted as a secret.
- `test:shell-browser`: the menu row picture differs by 4.40% (light 1440), 7.15% (light 900), 4.34% (dark 1440) and 7.07% (dark 900).

The first two probably come from this machine's environment, and the pictures from its fonts; neither was confirmed.

Extra, outside the two workflows: the SoundCraft and LightCraft cases of `craft-modules.e2e.test.ts` passed (2 of 2).
