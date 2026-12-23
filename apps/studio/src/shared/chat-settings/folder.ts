import { useEffect, useState } from 'react';
import type { ChatPaneWorkingDirectoryAccess } from '@jini-ai/chat/react/chat-pane';
import { z } from 'zod';
import type { StudioApi } from '../api.js';

const status = z.object({ available: z.boolean(), reason: z.string().optional(), exists: z.boolean().optional(), recent: z.array(z.string()) });
const picked = z.object({ path: z.string().nullable() });

async function value<T>(call: ReturnType<StudioApi['invoke']>, schema: z.ZodType<T>) {
  const reply = await call;
  if (!reply.ok) throw new Error(reply.message);
  return schema.parse(reply.value);
}
const folderStatus = (api: StudioApi, directory?: string) => value(api.invoke('chat.folder.status', { directory }), status);

/** Jini's folder effects over Studio's chooser tools. */
export function folderAccess(api: StudioApi): ChatPaneWorkingDirectoryAccess {
  return {
    pickWorkingDirectory: async () => (await value(api.invoke('chat.folder.pick', {}), picked)).path,
    recentDirectories: async () => (await folderStatus(api)).recent,
    directoryExists: async directory => (await folderStatus(api, directory)).exists ?? false,
  };
}

/** Whether this computer has a folder chooser, and why not. Unknown until the server answers. */
export function useFolderStatus({ api, enabled }: { api: StudioApi; enabled: boolean }) {
  const [state, setState] = useState<{ available: boolean; reason?: string }>();
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void folderStatus(api).then(next => { if (current) setState(next); }).catch(() => undefined);
    return () => { current = false; };
  }, [api, enabled]);
  return state;
}
