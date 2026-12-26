# Trial: AI chat suite run of 2026-12-26

Judged outputs for `development/reports/ai-chat-suite.md` on the branch `test/ai-suite-all-modules`, so the results can be checked.

- `cases/<id>/`: the files the case made, `transcript.md`, `result.json` and the judge's `verdict.json`. `report.md` sums them up.
- `first-attempts/`: the first runs of cases 26 and 28, before the request named the module. The first run of case 08 made nothing.
- `vectorcraft-window-commands/`: the probe script (the run with 22 commands, then extra runs for the retried and cross-checked ones), its raw rows (`rows.keep.json` first run, `rows.json` with retries, `rows4.json` cross-checks), saved SVGs and window screenshots (shrunk to 900 px).

Not included: the runner's driver folders (full model requests), Studio logs and fixtures, which the suite generates.
