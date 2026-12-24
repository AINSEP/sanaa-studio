# Phase 2a · Studio chat

## Built

- The dock holds one conversation across Library, Canvas and Video. It streams CLI text through the existing Jini ChatPane and restores the latest 60 rows from SQLite on open. Tool calls and results are shown inline. The local tool console still accepts plain-text searches, `/describe TOOL`, and `/invoke` with a JSON call.
- The provider picker and status card distinguish installation from verified subscription sign-in. `chat.providers` reads the same status. The setup card shows the install and sign-in commands and offers a recheck. Studio does not accept, store or forward provider API keys.
- The on-demand worker owns Claude Code and Codex CLI launches. It resolves the login-shell PATH, uses pinned model choices, and reaches Studio through a short-lived MCP bearer. It does not load Studio's database or receive the owner credential. The Studio dispatcher remains the only path to app tools.
- `get_page_context` includes the active Library folder, Canvas document/artboard/layer, or Video job, plus selected and visible IDs. A normal edit such as rename does not make an approval card. Trash does, and the model's MCP call waits for an owner decision. The card shows the verified arguments and accepts one approval or a decline. Ending or stopping the run revokes its bearer and pending approvals.
- Codex uses the Jini app-owned session store, with its own rollouts and SQLite index. Session references persist in Studio SQLite and are scoped to the provider, pinned models, access policy and working directory. A quiet failed resume may try fresh once. A failed turn that emitted text or tool activity is never replayed. Per-turn timing receipts report spawn to MCP readiness and first text without recording prompt or credential values.
- The existing memory chip and `diagnostics.memory.get` remain available. The worker parks after 15 idle minutes, has one active turn, and uses bounded replies, history reads and timeouts. The app's existing process sampler includes worker descendants when process readings are available.

## Decisions and limits

- **Gemini CLI** is detected but cannot be selected for model chat. Google ended Gemini CLI service for individual accounts, including Google AI Pro and Ultra, and Jini 0.7.7 has no Gemini CLI runtime. This release does not silently switch to Antigravity, support legacy enterprise Gemini CLI, or request an API key. [Google's Gemini CLI announcement](https://github.com/google-gemini/gemini-cli/discussions/28017)
- **Local authority.** Claude and Codex use the specified native CLI access policy (since 2026-12-23: full access by default, Studio's MCP tools only when Full CLI access is off). The approval cards govern Studio actions, not arbitrary actions performed by native CLI tools outside Studio. The worker does not mount an OS filesystem sandbox. This phase ships no posting, outbound messaging or spend tools, so Trash is the applicable protected action today.
- **One dock thread.** No conversation switcher, long-term memory extraction, transcript search or history-delete UI. The durable transcript is local. A disconnected stream cancels the reply instead of reattaching. Host failure can interrupt an in-flight turn. Watch-mode actions, cross-platform GUI packaging, memory soak and a hard RSS cap remain open.
- **Models and history.** The picker selects a provider, not freeform model IDs or effort. Claude uses the `sonnet` CLI alias and Codex uses `gpt-5.4`. A cold start takes a bounded transcript from SQLite, while a resume sends only the newest message. Ordinary console commands do not enter the model prompt. See [Jini integration requests](../jini-requests.md) for the pinned-package shims.

## Verification

- `pnpm check` passed serially with 24 tests, 28 mapped Studio operations and 41 marked controls. The focused lint, boundaries, typecheck, parity and dictionary gates passed again after the browser fixes. The final dictionary gate counted 149 static labels.
- The shared provider contract passed against an honest fake and the separate subprocess adapter. The fake model exercised the real SSE and scoped MCP routes, an unapproved rename, both approval decisions for Trash, denied agent self-approval, SQLite reload and cancellation. A scripted CLI fixture tested the actual native launcher, Jini Codex MCP staging, streamed tool receipts and session resume without calling a model service.
- A signed-in Codex smoke reached the real installed CLI. The process emitted `Error: failed to initialize in-process app-server client: Operation not permitted (os error 1)` and exited with code 1. The execution sandbox rejected the escalation request with `Rejected("approval request failed")`. No live model reply or live model tool call was verified. Gemini CLI was found but is unsupported for the requested sign-in, and the worker could not verify Claude subscription sign-in inside the sandbox.
- A targeted migration test initially found `no such table: ai_chat_messages` because a prepared SQLite statement ran only the first DDL statement. The migration now executes the pinned DDL on the same connection inside the migration transaction. A targeted transcript assertion also found that the published tail projection omitted run status. The bounded adapter now retains it. The final gate passed both cases.

- The browser render initially reported `Chat MCP-UI and A2UI cards need <ChatSurfacesProvider surfaces={...}> above them`, then `@jini-ai/ui selects and secret inputs need <UiKitProvider kit={...}> at the app root`. The dock also showed `Choose a model to send.` even with a server-pinned provider. Studio now binds both published contexts, uses Jini's provider-only mode, and ships the icon font required by its generated stylesheet. The rebuilt browser rendered the provider statuses and ready composer without those errors. A browser click was not permitted by the tool (`interactive approval is unavailable in exec mode`), so console delivery and history are verified by HTTP and adapter tests, not a Playwright click-through.
- `pnpm build` passed. Vite reports ignored dependency `"use client"` directives and a large Studio client bundle (1,739.11 kB minified, 494.12 kB gzip). Starting `node apps/server/dist/server.mjs` with an isolated workspace printed `SANAA_READY` and stopped cleanly on SIGINT. The post-build smoke verified history routes and a streamed local console result through the worker.
- `pnpm emit:check` initially returned `TS2742: The inferred type ... cannot be named without a reference to .../zod/v4/core/util.cjs`. Explicit return types at the feature and adapter boundaries fixed declaration emit.
- The first dependency refresh stopped at Electron's postinstall with `EPERM: operation not permitted, mkdir` in the system Electron cache. The verification install used `ELECTRON_SKIP_BINARY_DOWNLOAD=1` to avoid downloading a desktop binary. No packaged Electron app was launched.

## Try it

```sh
pnpm install --frozen-lockfile
pnpm build
node apps/server/dist/server.mjs
```

Open the loopback address printed as `SANAA_READY`. Sign in from a terminal with `claude auth login` or `codex login` using the corresponding subscription, then click **Recheck sign-in**. Ask “What page and selection are open?” or choose **Local tool console** and search for “trim footage”. To see an approval, ask the assistant to move a disposable Library asset to Trash and decline the card first.

For targeted regression testing:

```sh
node --conditions=@sanaa/source --import tsx --test --test-concurrency=1 apps/server/tests/chat.test.ts apps/studio/tests/chat-parity.test.ts
node --conditions=@sanaa/source --import tsx --test apps/server/tests/bundle-smoke.test.ts
```
