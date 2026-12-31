import { z } from 'zod';
import type { StudioApi } from '../../shared/api.js';
import { checked, guidance, removed, section } from '../../shared/extension-data.js';

const skill = z.object({ toolId: z.string(), name: z.string(), description: z.string(), enabled: z.boolean() });
export function skillsData(api: StudioApi) {
  const list = section(() => api.invoke('skills.list', {}), skill);
  return { ...list, examples: [
    '---\nname: caption-review\ndescription: Check captions before export\n---\nFlag long lines, missing speaker names and unclear timing. Suggest shorter alternatives.',
    '---\nname: export-review\ndescription: Review a media export plan\n---\nCompare dimensions, aspect ratio, audio and file format with the delivery brief. List missing requirements.',
  ],
  add: (markdown: string) => checked(api.invoke('skills.add', { markdown }), skill),
  setEnabled: (toolId: string, enabled: boolean) => checked(api.invoke('skills.set_enabled', { toolId, enabled }), z.object({ updated: z.boolean() })),
  read: (toolId: string, file?: string) => checked(api.invoke('skills.read', { toolId, file }), guidance),
  remove: (toolId: string, approval?: string) => checked(api.invoke('skills.remove', { toolId }, approval), removed),
  };
}
