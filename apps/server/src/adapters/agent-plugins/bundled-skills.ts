import * as filesystem from 'node:fs/promises';
import { join } from 'node:path';
import { createSkillFileReader } from '@jini-ai/agent-plugins/lifecycle';
import { parseAgentPluginManifest } from '@jini-ai/agent-plugins/manifest';
import { Refusal } from '@sanaa/contracts';

const studio = 'sanaa-studio';
const craft = 'craft-modules';
const modules = new Set([
  'anicraft', 'deckcraft', 'designcraft', 'effectcraft', 'figcraft', 'filmcraft', 'lightcraft',
  'materialcraft', 'pdfcraft', 'photocraft', 'soundcraft', 'texturecraft', 'vectorcraft',
]);

export function bundledSkills(root: string) {
  const packages = new Map([
    ['sanaa/sanaa-studio', { folder: studio, skills: new Set([studio]), defaultSkill: studio }],
    ['sanaa/craft-modules', { folder: craft, skills: modules, defaultSkill: undefined }],
  ]);

  return async ({ id, skill }: { id: string; skill?: string }) => {
    const entry = packages.get(id);
    if (!entry) return undefined;
    const name = skill ?? entry.defaultSkill;
    if (!name || !entry.skills.has(name)) throw new Refusal('not_found', 'That bundled skill is unavailable.');
    // Resolve both path segments from the bundled inventory before handing the file to Jini.
    const packageRoot = join(root, entry.folder);
    const value: unknown = JSON.parse(await filesystem.readFile(join(packageRoot, 'plugin.json'), 'utf8'));
    const parsed = parseAgentPluginManifest({ value });
    if (!parsed.ok || parsed.manifest.id !== id) throw new Error('Invalid bundled Studio agent plugin manifest.');
    const reader = createSkillFileReader({ skillRoot: join(packageRoot, 'skills', name), filesystem });
    const { text } = await reader.read({});
    if (!text) throw new Refusal('not_found', 'That bundled skill is unavailable.');
    return { id, skill: name, guidance: text };
  };
}
