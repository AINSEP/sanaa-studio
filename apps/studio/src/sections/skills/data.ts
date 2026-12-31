import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { guidance, removed, section } from '../../shared/extension-data.js';

const skill = z.object({ toolId: z.string(), name: z.string(), description: z.string(), enabled: z.boolean() });
export function skillsData(api: StudioApi) {
  const { list, call } = section(api, 'skills', skill);
  return { ...list, examples: [
    '---\nname: caption-review\ndescription: Check captions before export\n---\nFlag long lines, missing speaker names and unclear timing. Suggest shorter alternatives.',
    '---\nname: export-review\ndescription: Review a media export plan\n---\nCompare dimensions, aspect ratio, audio and file format with the delivery brief. List missing requirements.',
  ],
  add: (markdown: string) => call('add', { markdown }, skill),
  setEnabled: (toolId: string, enabled: boolean) => call('set_enabled', { toolId, enabled }, z.object({ updated: z.boolean() })),
  read: (toolId: string, file?: string) => call('read', { toolId, file }, guidance),
  remove: (toolId: string, approval?: string) => call('remove', { toolId }, removed, approval),
  };
}
