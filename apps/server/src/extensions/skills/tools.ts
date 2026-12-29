import { defineTool, empty, lookUp, unread } from '@sanaa/contracts';
import { z } from 'zod';

type Skill = { toolId: string; name: string; description: string; enabled: boolean };
type Target = { toolId: string };
type SkillRead = Target & { file?: string };

export type Skills = {
  list(): Promise<readonly Skill[]>;
  add(markdown: string): Promise<Skill>;
  setEnabled(input: Target & { enabled: boolean }): Promise<void>;
  remove(toolId: string): Promise<void>;
  read(input: SkillRead): Promise<{ text: string; files: readonly string[]; note?: string }>;
};

const target = z.strictObject({ toolId: z.string().min(1) });
const example = { toolId: 'skill_review' };
const metadata = ({ toolId, name, description, enabled }: Skill) => ({ toolId, name, description, enabled });

export function skillTools(skills: Skills) {
  return { tools: [
    defineTool({ id: 'skills.list', description: 'List standalone skills and their enabled status. Use skills.read to load instructions.',
      input: empty, example: {}, risk: 'read', run: async () => (await skills.list()).map(metadata) }),
    defineTool({ id: 'skills.add', description: 'Install a standalone skill from SKILL.md text with name and description frontmatter.',
      input: z.strictObject({ markdown: z.string().min(1) }),
      example: { markdown: '---\nname: review\ndescription: Review a draft\n---\nCheck the draft for clarity.' },
      risk: 'write', run: async ({ markdown }) => metadata(await skills.add(markdown)) }),
    defineTool({ id: 'skills.set_enabled', description: 'Turn a standalone skill on or off using its ID from skills.list.',
      input: target.extend({ enabled: z.boolean() }), example: { ...example, enabled: true }, risk: 'write',
      run: async input => { await skills.setEnabled(input); return { updated: true }; } }),
    defineTool({ id: 'skills.remove', approvalLabel: 'Delete standalone skill',
      approvalSubject: ({ toolId }) => skillRemoval(skills, toolId), description: 'Remove a standalone skill by ID. Requires owner approval.',
      input: target, example, risk: 'irreversible', approval: 'always',
      run: async ({ toolId }) => { await skills.remove(toolId); return { removed: true }; } }),
    defineTool({ id: 'skills.read', description: 'Read an enabled standalone skill by ID, or read one of its listed supporting files.',
      input: target.extend({ file: z.string().min(1).optional() }), example, risk: 'read', run: input => skills.read(input) }),
  ] };
}

async function skillRemoval(skills: Skills, toolId: string) {
  const skill = await lookUp(async () => (await skills.list()).find(row => row.toolId === toolId));
  if (!skill) return unread('Delete a skill Studio could not identify (ID {id})?', toolId);
  return { sentence: 'Delete the standalone skill {name}?', values: { name: skill.name }, covers: ['toolId'] };
}
