# AGENTS.md — Sanaa Studio

Sanaa ("art" in Swahili) is an AI-native creative and media studio: an image canvas, a video editor, motion design, animation and audio, where every user action is a typed tool the AI can call.

## Bootstrap
- For any work in this repository, read and follow `AI-Dev-Shop/AGENTS.md` first (skip it for `<<SUBAGENT_DISPATCH>>` and `<<PEER_DISPATCH>>` prompts).
- Where the owner's rules below conflict with the AI-Dev-Shop pipeline, the owner's rules win.

## Talking to the owner — attention only, no play-by-play (standing rule)

The owner does not want progress narration. Send a message to the owner only when one of these is true:
- **It needs their action:** an approval, a sign-in, a permission prompt, a merge or publish they must OK.
- **It needs their decision or opinion:** a choice that is theirs to make (licence, pricing, scope, product behaviour).
- **Something is on fire:** main or a release is broken, data is at risk, a security problem, or work is blocked with no way forward.

Otherwise stay quiet: no per-commit, per-CI-run or per-heartbeat updates, no "still running", no relaying routine peer reports. Keep the ledger, commit messages and handoff files as the record instead. When something does need them, lead with what you need from them, in a line or two.

## Owner rules
- **Plugins, tools and features (2026-12-20).** Plugins and tools are unrestricted and features default on. Use approval cards before spend, post, send and delete, obtain consent before tracking, and protect secrets. Keep owner-route authentication, credential-free child processes, traversal and SSRF guards, redaction, Craft confinement, and upload, archive and memory protections. Accept new fields in external manifests and catalogs while validating the fields Studio reads.
- **Chat CLI access (2026-12-23).** Full native CLI access (shell, files, web, subagents, workflows, personal setup and login environment) is on by default. Chats are limited to Studio's MCP tools only when the owner turns **Full CLI access** off in Chat settings.
- **AI app template.** Build to the owner's private AI app template (desktop path, iron rule, gates). It lives outside this repo; never copy it here. Local agents: its path and the sibling reference apps are listed in `AGENTS.local.md` (gitignored).
- **Jini first (apps use Jini; generic code lives in Jini).** Sanaa keeps only product glue: Craft engines, the canvas, video and project model, fonts, brand kit and FFmpeg. Everything generic lives in Jini: connectors and notifications (Slack, email, webhooks), OAuth, file and spreadsheet readers (CSV, PDF, Word, Excel), schedulers and recurring jobs, voice and push-to-talk, charts, search, calendars, process runners, sandboxes, installers, HTTP helpers, SQL adapters, redaction, undo and approvals.
  - Before writing any of these, read Jini's `CAPABILITIES.md` ("Looking for X?") and wire the entry point it names through a Sanaa port. A Jini package Sanaa doesn't depend on yet is not a gap: add it, pinned like the others. Check the package's README and exports before deciding it can't do the job (for example, `@jini-ai/file-processor` reads CSV, and `@jini-ai/integrations/webhooks` posts outbound webhooks with retries).
  - If Jini lacks it or is close but missing an option, do not build a copy in Sanaa, not even a small one with a note. Send Jini a one-line spec and leave the feature waiting for it. Only the owner or the Jini steward can approve a gap, as an entry in `development/jini-gaps.json` (PR label `jini-gap-approved`).
  - Every PR body carries a `Jini check:` line: the Jini entry point used, the gap spec sent, or `product-only`.
  - `pnpm jini-first` (run in CI) fails a change that adds generic code without one of these.
  - Reuse `@jini-ai/*` from the npm registry, each package pinned exactly, never a linked checkout. Never patch Jini.
- **Talking to other apps.** Other apps reach Sanaa only through MCP (maybe A2A later). No direct imports from, or calls to, other products.
- **FFmpeg ships inside the full desktop app** (ffmpeg and ffprobe, an LGPL build with its license notices). A possible future Lite edition may leave it out and find a system copy instead. **Other heavy tools are optional external installs, found at runtime and never bundled:** Python ML models and large AI models. Sanaa never installs or integrates ComfyUI or Blender. Run them with argument arrays (never shell strings built from user text), timeouts, cancellation, and an owner plus a cleanup for every child process.
- **Public-safe.** This repo may be public. Never commit private notes or the private template's contents; `research/`, `ADS-memory/` and `AI-Dev-Shop/` stay gitignored.
- **Delegate heavy research** to the Codex or Antigravity CLIs, not Claude subagents.
- **5 Whys before every fix.** Root-cause each AI test failure, repeated bug, or bug seen in more than one app: ask "why?" from the symptom until you reach a structural cause, backing each step with evidence (log, tool call, file:line). "The model made a mistake" is never the root. Name the layer (app, Jini or template) and fix shared causes once at that layer.
- Every bug-fix commit carries one `Root: …` line. The full rule and a worked example are in the private template (path in `AGENTS.local.md`).

## Bug records (JPL)
JPL is the owner's private bug database, shared by all their apps. It lives outside this repo; never copy its contents or row numbers here.

- **Save every fix (2026-12-24).** When you fix a bug, save it in JPL in the same session, before you call it done: `root_cause` (why it happened, not the symptom), `fix` (what changed, with the commit or PR) and `verified_how`. Add `five_whys` when the cause was not obvious, the bug came back, or other apps could have it. If the bug has no row yet, add one. Test failures that are not product defects are not bug rows.
- Command: `jpl update bug#N --status fixed --root-cause "…" --fix "…" --verified-how "…"` (`jpl columns bug` lists the fields).
