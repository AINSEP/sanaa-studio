# Sanaa Studio phase 1 scaffold

## Result

The workspace now runs as a local Studio host with Library, Canvas and Video routes. The Electron shell and browser mode share the same compiled server and tool dispatcher. The first-party tool registry is available to Studio, local MCP clients and browsers with WebMCP. The dock uses a Jini ChatPane backed by a separately spawned, MCP-only tool console.

| Area | Built |
| --- | --- |
| Workspace | Nine pnpm workspaces, checked-in frozen lockfile, pinned Jini 0.7.7, isolated Zod 3 peers, TypeScript config, sequential build, ESLint function/nesting/complexity gates, AST import and composition checks, action parity with an empty gap baseline, English dictionary check, metrics and CI. |
| Server | Explicit slice bindings and bridges, one dispatcher, input parsing and typed refusals, Jini FTS5 catalog, one SQLite migration history with pinned checksums, private incidents with a no-op observability provider, approval review, append-only activity, and loopback HTTP/MCP. |
| Library | Owner-staged uploads, immutable content-addressed originals, list and name search, rename/move, nested folders with cycle checks, Trash/restore, ranged delivery and stable import receipts. Derived assets store source IDs, operation and parameters. |
| Canvas | Versioned documents with readable slugs, pages, artboards and four layer kinds. Locators report normalized top-left bounds. Tools handle anchors, rotation, z-order, one persisted undo and Sharp PNG export to Library. The Studio SVG renderer is replaceable independently of the document. |
| Video | One bounded job worker over the native FFmpeg provider. Probe, poster, trim, concat and transcode. Persistent job IDs, streamed progress, timeout, cancellation, temporary output and atomic publication. Probe updates metadata on the existing source rather than duplicating it. All four rendering edits produce new library assets. |
| Shells | Loopback browser mode, pinned Electron with a privileged `sanaa://studio` protocol and one sandboxed `window.sanaa` preload, loopback-only automation with off switch, workspace context, memory/CPU view and matching diagnostics tool. The desktop staging script copies compiled payloads and installed sharp dependencies into extraResources. |
| Agent | Private, on-demand subprocess, stripped environment, no product DB dependency or model-provider keys, one active request and 15-minute idle parking. It reaches Studio through MCP and doesn't get owner authority. |

## What is stubbed or still open

- **FFmpeg download source.** The installed-binary discovery path is working. Provisioning is implemented and tested with an injected source, but production has no verified, pinned LGPL artifact feed. The setup card and `media.ffmpeg.install` explain this. The current MP4 path expects `libx264` and AAC. No binary or source URL is shipped.
- **Model-backed chat and watch mode.** The dock runs search and typed commands through the real MCP route. It does not bundle a language model, CLI sign-in, conversation persistence, AG-UI runs or watch-mode form journeys. External model clients can call the same registry now. Single active Studio context is kept in memory. Native WebMCP depends on browser support. Owner file selection and upload staging are transport steps, not remote filesystem access.
- **Editing depth.** The Canvas inspector uses forms, not direct pointer manipulation. The SVG preview is interim and text layout is intentionally limited. Video has no timeline or browser-only renderer. There is no Projects slice, heavy external provider or optional visual plugin in this phase.
- **Retention and undo.** Trash stays recoverable with no timed purge. Canvas undo covers the immediately preceding edit. Library Trash has restore. There is no generalized cross-feature undo ledger or automated unreferenced-blob reclamation. Incomplete video jobs fail on restart and require an explicit retry. No completed output is automatically replayed.
- **Operational depth.** No credential vault is needed for the local console. There is no platform sandbox proving process-level filesystem denial, per-workspace sleep/stop for this single workspace, hard RSS cap or memory soak. The lifecycle is deliberately small and does not include arbitrary plugin install/activation. Electron GUI, CDP socket binding on live platforms, packaged artifacts and real-model journeys still need integrator verification. The static action gate does not replace browser journey tests.

## Decisions made in this scaffold

- **One local workspace and one writer.** Browser data defaults to `.sanaa/`, desktop data to its application data directory. A PID file prevents simultaneous hosts from reusing staging files. A crash that leaves a stale PID file requires checking the recorded PID and removing the stale marker before restarting.
- **Private by default.** No telemetry destination or model network account is configured. The HTTP app binds to loopback, rejects cross-origin access and authenticates owner tool calls separately from the MCP bearer. The MCP descriptor is regenerated per launch. The worker inherits neither the host environment nor the app data path.
- **Storage and ids.** Use Node's SQLite with a small Jini-compatible driver adapter to share the server binary path under Electron without a custom SQLite ABI. Records use UUIDs, cursor order is by stable ID, and canvases also have readable slugs. Import receipt and job IDs are distinct from byte hashes. Folder moves validate the entire chain to rule out cycles. A video job's stored intent is the queue record.
- **Limits and formats.** Local media caps at 64 MiB per item. Staged references are short-lived. The video pool runs one job at a time with up to eight active or pending requests and a three-minute render deadline. Concat normalizes to 1280 × 720/30 fps and fills missing audio with silence. Outputs are size-checked before adoption. A separate job publication step checks cancellation before recording the output.
- **Canvas conventions.** New artboards default to 1280 × 720. Groups express paint order and ancestor rotation, and children retain artboard-space coordinates. Locators report each layer's unrotated box, not an axis-aligned outline of the transformed drawing. Sharp renders from the same document geometry rather than storing renderer state.
- **Tool discovery and gates.** Tool discovery uses Jini FTS5 with keywords and examples fetched on demand. The AST gates use the existing TypeScript parser and ESLint/SonarJS rules. The app-specific edge and control tables stay small and explicit. HTTP and native OS effects are injected at composition rather than imported into slices. The latest canvas edit can be undone using a revision-checked write. Phase 1 has one English dictionary.
- **Desktop automation.** Default CDP port is 9222 and the adapter requests loopback-only binding. There is an explicit environment override and an off switch. It is a separate local development/automation surface from authenticated MCP.

See [Jini integration requests](../jini-requests.md) for the full list of upstream gaps and host adaptations. No Jini source was patched.

## Verification

- Frozen pnpm install and TypeScript typecheck. Lint, AST boundaries, parity, dictionary and metrics gates run independently.
- Targeted suites ran one file at a time for the Library, Canvas and Video memory/SQLite contracts, caller policy, wired catalog examples, desktop flag/protocol behavior and Studio transport parity.
- The native video smoke test exercised all five operations on small generated media through the installed FFmpeg and ffprobe. It checked ordered concat provenance and unchanged source bytes.
- The installer test checked bad-download rejection, rollback and successful checksum-verified provisioning through fixtures.
- The loopback/MCP test checked cross-origin refusal, protected agent Trash and owner approval, replay of a completed import, byte-range delivery, and a real Sharp PNG containing a library image.
- The serial build, desktop payload staging and compiled smoke passed. The smoke checked history routes and a streamed catalog reply through the spawned agent. A Vite peer-resolution failure was fixed by explicitly declaring the published browser-side runtime peer.
- The full local test command, GUI walkthrough, model evals, installer packaging and platform CI were not run locally. The Vite build reports a large Studio bundle and an ignored upstream client directive. No commit or push was performed.

## Commands

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm studio
pnpm desktop
```

Run only one of the two shells for a shared data directory. For a focused or compiled verification:

```sh
pnpm typecheck
node --conditions=@sanaa/source --import tsx --test features/video/tests/video.test.ts
node --conditions=@sanaa/source --import tsx --test apps/server/tests/bundle-smoke.test.ts
```

CI runs `pnpm check`, declaration emit, serial build, and a compiled smoke. Desktop artifact staging is separate:

```sh
node apps/desktop/scripts/stage-payload.mjs
pnpm --filter @sanaa/desktop exec electron-builder --dir --publish never
```

Integrator next steps are to review the diff, run the desktop and browser journeys in an isolated fixture workspace, validate the packaged automation socket and installer source per platform, and decide the sequencing for model chat, watch bindings and retention.
