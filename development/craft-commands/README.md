# Craft command audit

The audit uses the production installer, pinned checksums, discovery, headless MCP transport, Bubblewrap
sandbox and job guards. Run it on Linux x64 with the repository's Node and pnpm versions, Bubblewrap,
FFmpeg, zip and unzip. Build the sandbox helper once before running it.

```sh
pnpm install --frozen-lockfile
node development/scripts/craft-launcher.mjs
node --conditions=@sanaa/source --import tsx development/craft-commands/run.mjs inputs
node --conditions=@sanaa/source --import tsx development/craft-commands/run.mjs run --engine materialcraft --dir out/craft-audit
```

Use a new log directory for each run. Omit `--engine` to visit all engines in catalog size order. To select
commands, use `--engine <id> --commands <comma-separated ids> --direct-only`. To take a reproducible
sample, use `--sample 5 --seed <seed> --direct-only`. Logs are created exclusively, so a second run
cannot replace earlier evidence.

Each command gets a fresh document and isolated engine process. Fixture modules supply documented
values, setup calls, generated media and applicable checks. To retry with a different setup or input,
add a `retry` to the recipe. The log preserves both attempts. An engine crash or timeout after dispatch
yields a failed command row and the next command starts in a new process.

The first JSON Lines row records the pinned version, checked-out commit, workflow run link when available,
selection, seed and clipping limit. An engine reply records the exact JSON-RPC line received over stdout,
excluding its newline delimiter, with an 8,192-byte UTF-8 prefix and SHA-256 of the complete line.
Studio rows capture dispatcher and job results as serialized JSON. Setup, inspections and the target
command have individual inputs, replies, timings and refusal data under `attempts`. An absent reply has a
null hash. Logs and generated media contain audit data and belong in artifacts or an ignored output directory.

`ran` records the execution outcome. `checked` records separate evidence from a recipe's expected result
and inspection, decoded output file or comparison against a direct reply. A missing or interrupted setup
gets a `gap` entry and does not count toward final rows. A failure may be listed in a fixture's `known`
record only with its matching reply substring, reason and supported fault attribution. A known failure
which succeeds is reported. Only give a skip when the operation needs a concrete exclusion, and record
the reason in that engine's `skips` record. Controls compare an unknown command, a compatible command
with an incompatible input type, and an output path outside the job. A command crash does not satisfy a
control that must return an explicit refusal.

The manual workflow uploads each raw log, verifies all selected catalog rows by identity and samples
five percent of the selected catalog across engines. A full run expects 7,927 final direct rows, with
Studio rows tracked separately. Replay compares execution, check and attribution outcomes and reports
missing baseline rows. The workflow never manufactures command results when a download, sandbox or
recipe is unavailable.

Recipe coverage is partial. Run `inputs` to inspect the per-engine progress. The suite remains red until
each selected command has an actual final row and each full engine run has the required Studio comparisons.
