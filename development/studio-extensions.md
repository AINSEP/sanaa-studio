# Studio extension services

The five Studio sections currently render empty states. The server's `load_agent_plugin` tool in `apps/server/src/composition/media-plugin.ts` reads the bundled FFmpeg manifest and guidance. Keep that tool's contract when adding agent plugin management. `studio.shell.navigate` resolves the five section routes.

| Studio section | Installed Jini 0.7.62 entry point |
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

The removal approval binds the installed digest set. If an archive changes before replay, refresh the list and request approval for the new set. The lifecycle installs packages and serves their guidance. Plugin-declared MCP transport provisioning still needs a host binding.

## Connectors screen calls

Use `POST /api/tools/call` for these actions. MCP exposes the same actions.

| Action ID | Input | Value |
| --- | --- | --- |
| `connectors.search` | `{search?, cursor?}` | Public registry listings and pagination metadata. Each listing returns `id`, `title`, `description`, `transport`, `endpoint` and `verifiedPublisher`. |
| `connectors.check` | `{secretId}` | `{availableTools}` after a successful authenticated MCP handshake and listing |

The owner pairs the vault key with the HTTPS endpoint when adding it. The check reads the current value and authenticates only to that endpoint. It refuses redirects and private network destinations. The check invokes no advertised tools and returns only their count.

## Remaining host bindings

- The Plugins section requires a host SDK and executable worker binding. The published plugin runtime supplies the lifecycle, but the existing provider adapter in `packages/trace-sqlite/src/index.ts` loads bundled providers only.
- Connector installation, persistent enablement, and access to advertised remote tools require the federation roster and connector installer bindings. Agent plug-in MCP provisioning depends on the same roster.
