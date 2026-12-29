# Craft AI suite

Multi-turn chat cases for Sanaa Studio. A real AI plays the model, Studio runs the real tools, and someone judges what came out. The cases are in `cases/`. [coverage.md](coverage.md) lists which cases would need each Studio tool.

## Run it with a real AI

Commands run from the repository root with Node 24. You need `ffmpeg`, `ffprobe` and `python3`. On Linux, Craft engines also need `bubblewrap` and the launcher, built once with `node development/scripts/craft-launcher.mjs`. `pdftoppm` helps with PDF previews. Build the page once with `pnpm build`. Where Playwright is installed, the runner keeps a Studio window open in a headless browser, as a real user does; without it the photo and PDF editors cannot open, and `result.json` says `studioWindow: false`.

1. `node development/craft-e2e/setup.mjs` downloads the engines the cases use into `development/craft-e2e/.engines` (or `CRAFT_E2E_ENGINES`). Later runs reuse them.
2. Start one case and leave it running: `node development/craft-e2e/run-case.mjs development/craft-e2e/cases/<id>.json`. It prints `SEAT <dir>`.
3. Give the AI under test that folder and nothing else: no case file, no id, no criteria, no earlier cases. Tell it:

   > You are a creative assistant. Run `node <dir>/seat.mjs` to read what you have been sent, and follow what it says. Call tools with `node <dir>/seat.mjs tool NAME`, JSON arguments on stdin. Answer the user with `node <dir>/seat.mjs say`, your reply on stdin. Carry on until it prints CONVERSATION OVER. Use no other files or commands.

   Each turn has five minutes, tool calls and jobs included.
4. Judge `development/craft-e2e/out/<id>/`: read `transcript.md` and `result.json`, open the files in `files/` and `previews/`, and check the case's expected outputs and criteria. For more preview frames run `node development/craft-e2e/frames.mjs <id> 8`. Write `out/<id>/verdict.json`:

   ```json
   { "verdict": "pass", "reasons": ["what you saw, criterion by criterion"] }
   ```

   The verdict is `pass`, `fail` or `unclear`.
5. `node development/craft-e2e/summarize.mjs` writes `out/report.md` and `out/report.json`. Pass case paths to report only those.

The runner plays the owner and approves every approval card. A case with `"decline": true` declines them.

## Parallel runs

Each case gets its own Studio, data folder and seat, and the data folder is deleted afterwards, so cases can run side by side. Set `CRAFT_E2E_OUT` (default `development/craft-e2e/out`) to keep two runs apart, such as `development/craft-e2e/out/first` and `.../out/final`; folders under `out/` stay out of git. Use the same value for `frames.mjs` and `summarize.mjs`. A case's output folder must not exist yet.

## What CI covers

`pnpm test` runs `tests/runner.test.mjs` with no AI, engine downloads or sandbox. It checks that every case is valid and its fixtures can be made, plays a small case through `seat.mjs` against a real Studio with a scripted model, and checks that a model that never answers fails the turn without leaving Studio running. Real engines and real model behaviour are only covered by the runs above.
