import { listingFromUrl } from '@jini-ai/connectors/catalog';
import { createMcpFederationInstaller, type ConnectorStore, type ConnectorStoreRow } from '@jini-ai/connectors/mcp';
import { Refusal } from '@sanaa/contracts';
import type { connectorSettings } from '../../adapters/sql/connector-settings.js';

type Row = { serverId: string; url: string; enabled: boolean; pluginId?: string };
function endpoint(url: string) {
  const parsed = listingFromUrl({ url }).remoteUrl;
  if (!parsed || /[?#]/.test(parsed)) throw new Refusal('invalid_input', 'Use a public HTTPS endpoint without query parameters.');
  return new URL(parsed).href;
}

function project(row: Row): ConnectorStoreRow[] {
  try {
    const url = endpoint(row.url);
    return [{ serverId: row.serverId, url, enabled: row.enabled, label: row.pluginId ?? new URL(url).hostname,
      transport: 'streamable_http', auth: 'none', command: null, args: null, hasCredentials: false, authorized: true }];
  } catch { return []; }
}

function managed(): never {
  throw new Refusal('conflict', 'Manage this connection through its agent plugin.');
}

export function connectorRoster(settings: ReturnType<typeof connectorSettings>, plugins: () => Promise<Row[]>) {
  const store: ConnectorStore = {
    async list() {
      const saved = await settings.list();
      const declared = await plugins();
      const counts = new Map<string, number>();
      for (const { serverId } of [...saved, ...declared]) counts.set(serverId, (counts.get(serverId) ?? 0) + 1);
      return [...saved, ...declared.filter(row => counts.get(row.serverId) === 1)].flatMap(project);
    },
    async find(id) { return (await store.list()).find(row => row.serverId === id) ?? null; },
    create: ({ serverId, listing }) => settings.add(serverId, endpoint(listing.remoteUrl ?? '')),
    async useOAuth() { managed(); },
    async setEnabled(id, enabled) { if (!await settings.toggle(id, enabled)) managed(); },
    async remove(id) { return await settings.remove(id) || managed(); },
  };
  const installer = createMcpFederationInstaller({ store, allowedToolNames: [] });
  return {
    list: () => installer.list(),
    async install(url: string) {
      try { return await installer.connect({ listing: { ...listingFromUrl({ url: endpoint(url) }), auth: 'none' } }); }
      catch { throw new Refusal('invalid_input', 'Choose an HTTPS connector without credentials, query or fragment.'); }
    },
    async target(id: string, disabledAllowed = false) {
      const row = await store.find(id);
      if (!row?.url || (!disabledAllowed && !row.enabled)) throw new Refusal('unavailable', 'Choose an installed, enabled connector.');
      return row.url;
    },
    async toggle(serverId: string, enabled: boolean) {
      await installer.setEnabled!(serverId, enabled);
      return { serverId, enabled };
    },
    async remove(id: string) { await installer.disconnect(id); return { removed: true }; },
  };
}
