# Chat status

Studio has one SQLite-backed conversation and a shared dock above the page router. Claude Code and Codex are subscription-only. The local console stays available independently of model sign-in. Legacy Gemini CLI is inventory-only.

The server owns the transcript and approval policy. A separately spawned worker owns each CLI process and its native session. Studio tools are only available to the worker via a run-scoped MCP bearer. Existing browser and external MCP transports still use the same dispatcher.

The composer is Jini's `ChatPane`: model and effort lists, the folder button and attachments come from it, wired in `apps/studio/src/shared/chat-controls.tsx`. Each conversation keeps its own provider, model, effort and folder; only a person's pick is saved, never Jini's fallback for a missing model.

Development fakes are only used in tests. The shared provider contract runs against a fake and the subprocess adapter. An additional scripted CLI fixture checks real IPC, native launch, MCP bridging and session resumption without contacting a model provider.

See [phase 2a](../../development/reports/phase-2a-chat.md) for verification and remaining limits.
