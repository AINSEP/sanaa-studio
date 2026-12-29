# Studio extension services

The five Studio sections currently render empty states. The server's `load_agent_plugin` tool in `apps/server/src/composition/media-plugin.ts` reads the bundled FFmpeg manifest and guidance. Keep that tool's contract when adding agent plugin management. `studio.shell.navigate` resolves the five section routes.

| Studio section | Installed Jini 0.7.62 entry point |
| --- | --- |
| Plugins | `@jini-ai/plugins/host/node` exports `createPluginRuntimeCore` for the Node host. `@jini-ai/plugins/host/sql` provides the activation repository adapter and `@jini-ai/plugins/host/tools` exposes management tool helpers. The host supplies the SDK and contribution bindings. |
| Agent Plugins | `@jini-ai/agent-plugins/lifecycle` exports `createAgentPluginLifecycle` for discovery, archive installation, activation and removal. `@jini-ai/agent-plugins/lifecycle/yauzl` adapts a ZIP reader. |
| Skills | `@jini-ai/agentic/skills/install` exports `createSkillInstaller` for listing, installation, enablement and removal. `@jini-ai/agentic/skills/install/node` supplies the Node filesystem adapter. Standalone skills use this installer, while packaged skills are indexed by the agent plugin lifecycle. |
| Secrets | `@jini-ai/db/secrets-vault` exports `SqlSecretsVaultRepo` and `createSecretsVaultMigrations`. `@jini-ai/platform/secrets/credential-sets` exports `SecretsVaultService`, and `@jini-ai/platform/secrets` provides `AesGcmSecretSealer` and `EnvOrFileKeyring`. Project safe metadata for management and resolve plaintext only within the server operation that consumes it. |
| Connectors | `@jini-ai/agent-plugins/connect` exports credential-card operations, connection status and connection tooling. It takes host ports for credential storage, access tokens and MCP. Bind credential resolution to the vault on the server. |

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

Use the authenticated Studio shell session to send `POST /api/secrets` with `{action: "add", label, value}` or `{action: "replace", id, revision, value}`. Responses contain `{id, label, revision}` in the Studio success envelope. Send raw credential values only to this route.

Use `secrets.list` with `{}` and `secrets.remove` with `{id, revision}` through the existing tool endpoint. These two actions also appear in MCP. Removal uses the same approval replay as skills. An agent-initiated credential entry flow needs a private input surface.
