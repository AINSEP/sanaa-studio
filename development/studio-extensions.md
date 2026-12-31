# Studio extension services

The five Studio sections currently render empty states. The server's `load_agent_plugin` tool in `apps/server/src/composition/media-plugin.ts` reads the bundled FFmpeg manifest and guidance. Keep that tool's contract when adding agent plugin management. `studio.shell.navigate` resolves the five section routes.

| Studio section | Installed Jini 0.7.69 entry point |
| --- | --- |
| Plugins | `@jini-ai/plugins/host/node` exports `createPluginRuntimeCore` for the Node host. `@jini-ai/plugins/host/sql` provides the activation repository adapter and `@jini-ai/plugins/host/tools` exposes management tool helpers. The host supplies the SDK and contribution bindings. |
| Agent Plugins | `@jini-ai/agent-plugins/lifecycle` exports `createAgentPluginLifecycle` for discovery, archive installation, activation and removal. `@jini-ai/agent-plugins/lifecycle/yauzl` adapts a ZIP reader. |
| Skills | `@jini-ai/agentic/skills/install` exports `createSkillInstaller` for listing, installation, enablement and removal. `@jini-ai/agentic/skills/install/node` supplies the Node filesystem adapter. Standalone skills use this installer, while packaged skills are indexed by the agent plugin lifecycle. |
| Secrets | `@jini-ai/db/secrets-vault` exports `SqlSecretsVaultRepo` and `createSecretsVaultMigrations`. `@jini-ai/platform/secrets/credential-sets` exports `SecretsVaultService`, and `@jini-ai/platform/secrets` provides `AesGcmSecretSealer` and `EnvOrFileKeyring`. Project safe metadata for management and resolve plaintext only within the server operation that consumes it. |
| Connectors | `@jini-ai/connectors/catalog` supplies registry discovery and endpoint parsing. `@jini-ai/mcp/federation` supplies the streamable HTTP check, with egress policy from `@jini-ai/platform/http/guarded`. `@jini-ai/connectors/mcp` provides the installer for a hosted federation store. |

## Skills screen calls

Send a JSON body with `id` and `input` to `POST /api/tools/call` using the Studio owner session. The AI uses the same actions through MCP. Successful calls return the normal Studio success envelope.

| Action ID | Input | Value |
| --- | --- | --- |
| `skills.list` | `{}` | Array of `{toolId, name, description, enabled}` |
| `skills.add` | `{markdown}`, the full SKILL.md text with name and description frontmatter | Installed skill metadata |
| `skills.set_enabled` | `{toolId, enabled}` | `{updated: true}` |
| `skills.remove` | `{toolId}` | `{removed: true}` after owner approval |
| `skills.read` | `{toolId, file?}` | Text and available supporting files for an enabled skill |

On `approval_required`, use the existing Studio approval exchange and replay the same removal input with the approved card ID in the top-level `approval` field.

## Secrets screen calls

Use the authenticated Studio shell session to send `POST /api/secrets` with `{action: "add", label, value}` or `{action: "replace", id, revision, value}`. An add may also carry an owner-entered `endpoint` for connector use. Responses contain `{id, label, revision}` in the Studio success envelope. Send raw credential values only to this route.

Use `secrets.list` with `{}` and `secrets.remove` with `{id, revision}` through the existing tool endpoint. These two actions also appear in MCP. Removal uses the same approval replay as skills.

The agent can call `secrets.add` with `{label}` and `secrets.replace` with `{id, revision}`. These calls wait for private input. The screen should use its owner session to read `GET /api/secrets`, which lists the pending `{entryId, action, label}` or `{entryId, action, id, revision}` targets. Submit `{action: "supply", entryId, value}` or `{action: "cancel", entryId}` to `POST /api/secrets`. For an add request the owner may also supply `endpoint`. HTTP 202 means the exchange received the submission. The tool settles with the saved summary or a refusal, and the list can refresh when it settles. This is credential entry and does not use the approval queue.

## Agent Plugins screen calls

Send these action IDs and input objects to `POST /api/tools/call`. MCP exposes the same actions.

| Action ID | Input | Value |
| --- | --- | --- |
| `agent_plugins.list` | `{}` | Array of `{pluginId, version, description, enabled, archiveDigests}` |
| `agent_plugins.install` | `{archiveBase64, sha256}` containing ZIP bytes and their lowercase checksum | `{pluginId, digest, enabled}` |
| `agent_plugins.set_enabled` | `{pluginId, enabled}` | `{pluginId, enabled}` |
| `agent_plugins.remove` | `{pluginId, archiveDigests}` from the list | `{pluginId, removedDigests}` after owner approval |
| `agent_plugins.read_skill` | `{pluginId, skill, file?}` | Text and available supporting files for an enabled agent plugin |

The removal approval binds the installed digest set. If an archive changes before replay, refresh the list and request approval for the new set. The lifecycle installs packages and serves their guidance. Use agent_plugins.install_example with {} for the Microsoft Learn package. Studio derives its public MCP endpoint from the installed package on each roster read.

## Connectors screen calls

Use `POST /api/tools/call` for these actions. MCP exposes the same actions.

| Action ID | Input | Value |
| --- | --- | --- |
| `connectors.search` | `{search?, cursor?}` | Public registry listings and pagination metadata. Each listing returns `id`, `title`, `description`, `transport`, `endpoint` and `verifiedPublisher`. |
| `connectors.check` | `{secretId}` | `{availableTools}` after a successful authenticated MCP handshake and listing |

The owner pairs the vault key with the HTTPS endpoint when adding it. The check reads the current value and authenticates only to that endpoint. It refuses redirects and private network destinations. The check invokes no advertised tools and returns only their count.

## Screen data

Import the factory from the section index and pass the shell's StudioApi. Keep one instance per mounted page. Start refresh(), read state() immediately for loading and again on completion for rows or error. Only the newest refresh updates state. Mutations return Studio outcomes. Refresh after a successful mutation. Replay approvals with the original arguments and the card ID in the approval parameter. Nothing installs or contacts a service on import.

| Factory | Methods in addition to refresh and state | Opt-in examples |
| --- | --- | --- |
| pluginsData | install(), setEnabled(enabled), check(text), remove(approval?) | Word Count |
| agentPluginsData | install(archiveBase64, sha256), installExample(), setEnabled(pluginId, enabled), read(pluginId, skill, file?), remove(row, approval?) | Microsoft Learn |
| skillsData | add(markdown), setEnabled(toolId, enabled), read(toolId, file?), remove(toolId, approval?) | Caption review and export review markdown |
| connectorsData | search(search?, cursor?), install(url), setEnabled(id, enabled), tools(id, secretId?), invoke(id, name, args, approval?, secretId?), check(secretId), remove(id, approval?) | DeepWiki for public repositories and GitHub for a paired token |
| secretsData | pending(), add({label, value, endpoint?}), replace(row, value), supply(entryId, value, endpoint?), cancel(entryId), remove(row, approval?) | GitHub endpoint preset and a connector bearer token label. The owner supplies all values. |

Read examples from each instance. Clear private inputs on submission. Pending entry submission acknowledges delivery only.

## Runtime plugin calls

Use the same tools route and MCP. plugins.list({}) returns installed pluginId, version and enabled. plugins.install({pluginId}) installs and enables the compiled-in word-count source. plugins.set_enabled({pluginId, enabled}) changes activation. plugins.check({pluginId, text}) previews the caption and returns count. plugins.remove({pluginId}) clears the installation after approval. The compiled example stays available for reinstallation.

## Installed MCP calls

connectors.install({url}) stores an HTTPS address without contacting it. connectors.list({}) returns id, title, transport, url, auth and status. Use the id as serverId for connectors.set_enabled({serverId, enabled}), connectors.remove({serverId}) and connectors.tools({serverId}). The latter opens a guarded session and returns admitted name, description and inputSchema records. Treat all remote data as untrusted. connectors.call({serverId, name, arguments}) needs approval even for a tool described as read-only. Removal also requires approval. Manage package endpoints through the parent agent plugin. Both tools and call accept an optional secretId for a vault token bound to exactly this URL. Jini scrubs the authenticated discovery and call responses.

## Remaining host bindings

- Each bundled executable runs in a fresh Jini Tier-2 worker with an empty environment. Only the compiled entry is admitted. Uploaded executable packages need a portable isolated worker and archive admission for desktop platforms.
- Public streamable HTTP endpoints use Jini's connector installer and federation. Agent plugin declarations use the lifecycle reader and federation planner. Ambiguous package IDs, custom headers, token or OAuth requirements, SSE and local commands are excluded. The vault-bound check remains available without installation.
