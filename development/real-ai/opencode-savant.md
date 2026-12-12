# OpenCode + SubQ real-AI checklist

This is the manual or agent-driven check for a real OpenCode run in Studio. It needs no browser driver.
Do not put tokens, keys or machine-specific absolute paths in this file or in any report.

Before sending anything, the shared machine-wide SubQ lock must be held and a slot granted. Refer to it by name; do not copy its path or connection details.

## 1. Preflight

1. Install OpenCode if needed, then run `opencode auth login` and choose SubQ.
2. Run `node development/real-ai/opencode-preflight.mjs`.
3. Fix every FAIL. A WARN about the bypass flag or `SUBQ_API_KEY` is expected and is not a blocker.

## 2. Throwaway Studio

1. Make an empty temporary data directory and start Studio with `SANAA_DATA_DIR` pointing at it, `SANAA_PORT` set to its own port and `SANAA_OPEN_BROWSER=0`.
2. Open Studio in a browser and select OpenCode in the chat picker.
3. Confirm the picker shows `subq/subq-savant-1.4`.
4. Restart the server.
5. Open a fresh browser context (a private window or a clean profile) and open Studio again.
6. Confirm OpenCode is still selected and the model is still shown. The selection is stored on the server, so the fresh context must not change it.

## 3. One real turn

1. With the SubQ lock held and a slot granted, send one short prompt.
2. Confirm the turn shows `subq/subq-savant-1.4`.
3. Confirm the AI trace for that run records the same model.
4. Stop the throwaway server and delete its temporary data directory.

Record PASS or FAIL with a short reason for each step. Never paste credentials, raw CLI output or local paths into the record.
