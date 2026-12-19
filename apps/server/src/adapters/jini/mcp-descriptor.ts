import { lstat, readFile, rm } from 'node:fs/promises';
import { writeFileAtomicAsync } from '@jini-ai/platform/fs';

export async function publishMcpDescriptor({ descriptor, address, mcpToken }: { descriptor: string; address: string; mcpToken: string }) {
  const content = JSON.stringify({ url: address + '/mcp', headers: { Authorization: 'Bearer ' + mcpToken } });
  try {
    await writeFileAtomicAsync({ filePath: descriptor, content }, { mode: 0o600, verifyOwnerOnly: true });
  } catch (error) {
    // Jini can report a directory sync error after the rename has committed.
    await removePublishedDescriptor(descriptor, content).catch(() => undefined);
    throw error;
  }
}

async function removePublishedDescriptor(path: string, content: string) {
  const stats = await lstat(path);
  if (!stats.isFile() || stats.size !== Buffer.byteLength(content)) return;
  if (await readFile(path, 'utf8') === content) await rm(path, { force: true });
}
