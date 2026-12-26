# AI chat cases 20, 26 and 30 on fix/chat-first-documents

Run on a throwaway local merge of `test/ai-suite-all-modules` into the branch at 222f555a, Linux x64, one fresh subagent per case.

| Case | run1-no-window | run2-with-window |
| --- | --- | --- |
| 20-pdf-page-photo-roundtrip | pass | pass |
| 26-flyer-from-nothing | pass (layout flaws, see verdict) | pass |
| 30-animation-from-nothing | pass | pass |

`run1-no-window` is a setup error kept for the record: the runner could not load Playwright, so no Studio window was open and no live editor could work. `run2-with-window` matches the README's setup and is the result to use.
