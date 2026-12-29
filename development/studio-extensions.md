# Studio extension services

The five Studio sections currently render empty states. The server's `load_agent_plugin` tool in `apps/server/src/composition/media-plugin.ts` reads the bundled FFmpeg manifest and guidance. Keep that tool's contract when adding agent plugin management. `studio.shell.navigate` resolves the five section routes.

| Studio section | Installed Jini 0.7.62 entry point |
| --- | --- |
| Plugins | `@jini-ai/plugins/host/node` exports `createPluginRuntimeCore` for the Node host. `@jini-ai/plugins/host/sql` provides the activation repository adapter and `@jini-ai/plugins/host/tools` exposes management tool helpers. The host supplies the SDK and contribution bindings. |
| Agent Plugins | `@jini-ai/agent-plugins/lifecycle` exports `createAgentPluginLifecycle` for discovery, archive installation, activation and removal. `@jini-ai/agent-plugins/lifecycle/yauzl` adapts a ZIP reader. |
| Skills | `@jini-ai/agentic/skills/install` exports `createSkillInstaller` for listing, installation, enablement and removal. `@jini-ai/agentic/skills/install/node` supplies the Node filesystem adapter. Standalone skills use this installer, while packaged skills are indexed by the agent plugin lifecycle. |
| Secrets | `@jini-ai/db/secrets-vault` exports `SqlSecretsVaultRepo` and `createSecretsVaultMigrations`. `@jini-ai/platform/secrets/credential-sets` exports `SecretsVaultService`, and `@jini-ai/platform/secrets` provides `AesGcmSecretSealer` and `EnvOrFileKeyring`. Project safe metadata for management and resolve plaintext only within the server operation that consumes it. |
| Connectors | `@jini-ai/agent-plugins/connect` exports credential-card operations, connection status and connection tooling. It takes host ports for credential storage, access tokens and MCP. Bind credential resolution to the vault on the server. |
