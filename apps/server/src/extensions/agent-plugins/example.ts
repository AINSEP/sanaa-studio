import { createHash } from 'node:crypto';
import { zipFolderFiles } from '@jini-ai/agent-plugins/folder-zip';

export async function docsExample() {
  const schema = 'https://agent-plugins.org/schemas/1.0.0/';
  const files = [
    new File([JSON.stringify({ $schema: schema + 'plugin.schema.json', name: 'studio-docs', version: '1.0.0',
      description: 'Check Microsoft Learn for Windows media and typography guidance.' })], 'docs/plugin.json'),
    new File([JSON.stringify({ $schema: schema + 'mcp.schema.json', mcpServers: {
      'studio-docs': { type: 'streamable-http', url: 'https://learn.microsoft.com/api/mcp' },
    } })], 'docs/mcp.json'),
  ];
  const archive = await zipFolderFiles({ files, maxBytes: 8192 });
  const bytes = Buffer.from(await archive.arrayBuffer());
  return { archiveBase64: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') };
}
