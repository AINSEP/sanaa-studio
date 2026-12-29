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

Each command gets a fresh document and isolated engine process. Every row names its `inputSource`:

- `reviewed`: a fixture module supplies documented values, setup calls, generated media and applicable
  checks, or a recorded skip. To retry with a different setup or input, add a `retry` to the recipe. The
  log preserves both attempts.
- `generated`: the command has no recipe. Its input is made from the pinned catalog's signature alone, on
  the engine's `ordinary` open document: required fields only, the first allowed value of a choice, small
  values by type and name, the setup's identifiers, a generated medium to read or a new file in the job's
  output folder to write. A signature which cannot be parsed is sent `{}` and the row says so in
  `inputNote`. Nothing is compared, so a pass is never confirmed: it is `changed` when the observed document
  differs afterwards, else `not-checked`. A clear
  refusal is `refused`: the engine answered, and the generated input was not good enough. It is counted in
  its own column, never as passed or as an engine fault, and does not fail the run.

  A recipe module may also list `states` as `{ when: /engine message/, steps }`. A generated input refused with
  a matching message is run once more, in a fresh process, with those steps applied to the ordinary document.
  If it is then refused for something else another state answers, both states' steps are applied in a new
  process, up to three states. The log keeps every attempt and the first reason. A command still refused
  stays `refused`.

  Where no state answers and the refusal names an optional catalog field which was not sent, as in "give `by`
  or `to`", the command is run again with that field filled from the catalog, for up to two fields. `prepared`
  records them.

For either source, a refusal in which the engine says the command cannot run in this mode at all (no headless
tool, host paths disabled for automation, a desktop window needed) is `unavailable`: counted in its own
column, never passed, never a fault.

For either source, a crash, a hang, a lost session, a reply which is not JSON-RPC, a JSON-RPC internal
error or a reported panic is an engine failure, and the next command starts in a new process. A reviewed
command's session is limited to 180 seconds and a generated one to 45 seconds.

A Studio case of a module's dedicated tool is compared with the direct recipe by its output files. A case of
`run_command` is compared by reply: a fresh engine opens a copy of the Studio source file under the staged name
and with the open steps of the adapter (`staged` and `open` in the engine's `studio` recipes), runs the same
steps, and passes the replies through the product's redaction and length limits. A recipe's `project` may drop
fields which differ by design. A long reply is compared over the part Studio keeps.
A case with `saved` is judged instead by the Library names of the files saved beside the document, in order.

Where a module exports `snapshot`, the whole saved document is compared too whenever no recipe judges the result, so a
change the inspection does not show still counts as `changed`. It is read twice each time; a document which saves
differently without a command is left out.

The first JSON Lines row records the pinned version, checked-out commit, workflow run link when available,
selection, seed and clipping limit. An engine reply records the exact JSON-RPC line received over stdout,
excluding its newline delimiter, with an 8,192-byte UTF-8 prefix and SHA-256 of the complete line.
Studio rows capture dispatcher and job results as serialized JSON. Setup, inspections and the target
command have individual inputs, replies, timings and refusal data under `attempts`. An absent reply has a
null hash. Logs and generated media contain audit data and belong in artifacts or an ignored output directory.

`ran` records the execution outcome: `passed`, `failed`, `skipped`, `unavailable` or, for a generated input
only, `refused`.
`checked` records separate evidence from a recipe's expected result
and inspection, decoded output file or comparison against a direct reply. `changed` is weaker: the document
differs, but no recipe says how it should, so it is counted apart from confirmed results. A missing or interrupted setup
gets a `gap` entry and does not count toward final rows. A failure may be listed in a fixture's `known`
record only with its matching reply substring, reason and supported fault attribution. A known failure
which succeeds is reported. Only give a skip when the operation needs a concrete exclusion, and record
the reason in that engine's `skips` record. Controls compare an unknown command, a compatible command
with an incompatible input type, and an output path outside the job. A command crash does not satisfy a
control that must return an explicit refusal.

The manual workflow uploads each raw log, verifies all selected catalog rows by identity and samples
five percent of the selected catalog across engines. A full run expects 7,980 final direct rows, with
Studio rows tracked separately. Replay compares execution, check and attribution outcomes and reports
missing baseline rows. The workflow never manufactures command results when a download, sandbox or
recipe is unavailable.

Every catalog command is run or has a recorded skip, but reviewed recipe coverage is partial: run `inputs`
to see how many commands of each engine are reviewed, generated and skipped. A generated pass shows only
that the engine accepted the call. The run is red for engine crashes and hangs, unknown failures of
reviewed inputs, failed controls, missing rows (including a generated command whose setup failed), catalog
differences and missing Studio comparisons. The job summary lists every engine failure and groups each engine's generated refusals by
the final response. The raw audit log retains the exact reasons, inputs and replies.

## Commands which cannot run

`features/<engine>/catalog/<version>.unavailable.json` lists the commands the engine declines in every
call, grouped by the reason the AI is told. The product marks them in `list_commands`, gives the reason
in `describe_command` and ranks them after the rest; it does not block them. The audit fails when a
listed command does not come back `unavailable`, and when an unlisted one does. After an engine update,
move or remove ids as the failure lines say.
