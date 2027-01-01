# OpenCode provider keys

The Studio shell can call openCodeKeys(api) from the opencode section. Only the owner session can use the underlying route. No agent tool accepts a key.

- list() sends GET /api/opencode/keys and returns the full Jini list in value.providers. Each row has providerId, label, saved, optional helpUrl, fields and optional requiredOneOf groups. Render the returned field names, labels, required and secret flags. A single key uses the name key. Multi-field providers use the returned names. Never prefill a saved value.
- save(providerId, values) sends POST /api/opencode/keys with that object as JSON. The server passes the owner's values into a private Jini secret card exchange, then seals the validated fields together. A repeat save replaces the complete provider record. Success returns only saved and providerId. Clear inputs after submission, reload the list and refresh CLI discovery. Do not put form values into chat, events or persisted page state.
- Choose an explicit provider/model from OpenCode for a keyed turn. The default continues to use the existing SubQ selection. A saved flag means stored locally. Only an actual provider response can confirm the key works.
- The worker reads only the selected record for launch. Probes receive no saved values. OpenCode runs with full CLI access, so the owner must trust the executable, its configuration and commands it launches. Native subprocess isolation requires support from the CLI.

Before shipping, verify on desktop that a signed-out OpenCode installation can select a provider model after a save, rejected credentials show the replacement guidance, rotation takes effect, and an existing SubQ session still resumes.
