# Studio agent plugins

Studio's existing `load_agent_plugin` tool in
`apps/server/src/composition/media-plugin.ts` serves the FFmpeg overlay.
The Agent Plugins and Skills pages are placeholders. Studio-owned guidance
follows the portable layout documented by the pinned
`@jini-ai/agent-plugins` package: a `plugin.json` manifest and one
`skills/<name>/SKILL.md` per skill. Studio provides the editing tools.

The host can use Jini's `createSkillFileReader` to deliver one skill on
demand through Studio's command surface. This works even when chat is
configured to use only Studio tools.
