import * as filesystem from 'node:fs/promises';
import { createSkillFileReader } from '@jini-ai/agent-plugins/lifecycle';
import {
  createNodeSkillFilesystem, createYauzlSkillArchiveReader, SkillInputError, validateSkillMarkdown,
} from '@jini-ai/agentic/skills/install';
import { resolveSkillLayout } from '@jini-ai/agentic/skills/site/layout';
import { installSkill, listManagedSkills, setSkillEnabled, uninstallSkill } from '@jini-ai/agentic/skills/site/install-service';
import { loadInstalledSkillToolSources } from '@jini-ai/agentic/skills/site/tool-registrations';
import { Refusal } from '@sanaa/contracts';
import { parse } from 'yaml';
import yauzl from 'yauzl';
import type { Skills } from './tools.js';

const yamlReader = { read: ({ yaml }: { yaml: string }): unknown => parse(yaml, { schema: 'failsafe', uniqueKeys: true, maxAliasCount: 0 }) };

function readFrontmatterField({ markdown, key }: { markdown: string; key: string }) {
  try {
    const { name, description } = validateSkillMarkdown({ markdown, yamlReader });
    return key === 'name' ? name : key === 'description' ? description : undefined;
  } catch {
    return undefined;
  }
}

async function skillAction<T>(operation: () => Promise<T>) {
  try { return await operation(); }
  catch (error) {
    // The package can include uploaded text in its validation errors.
    if (error instanceof SkillInputError) throw new Refusal('invalid_input', 'Check the skill files and the installed skill name.');
    throw error;
  }
}

export function openSkills(root: string): Skills {
  const skillLayout = resolveSkillLayout({ siteDir: root, env: {}, host: {
    overrideEnvVar: 'SANAA_SKILLS_ROOT',
    legacyStateFileNames: [],
    processEnv: () => ({}),
    resolveSiteRoot: () => root,
    filesystem: createNodeSkillFilesystem({}),
    archiveReader: createYauzlSkillArchiveReader({ yauzl }),
    yamlReader,
    readFrontmatterField,
    createFileReader: ({ skillRoot }) => createSkillFileReader({ skillRoot, filesystem }),
    installers: new Map(),
    requireToolPermission: async () => { throw new Refusal('unavailable', 'Use the Studio skill tools.'); },
    reportLifecycleEvent: () => undefined,
    reportSkippedFolder: () => undefined,
  } });
  const context = { workspaceId: 'studio-owner', skillLayout, siteBinding: { dir: root } };
  return {
    list: () => skillAction(() => listManagedSkills(context)),
    add: async markdown => skillAction(() => installSkill({ ...context, files: [
      { path: 'SKILL.md', contentBase64: Buffer.from(markdown).toString('base64') },
    ] })),
    setEnabled: ({ toolId, enabled }) => skillAction(() => setSkillEnabled({ ...context, toolId, enabled })),
    remove: toolId => skillAction(() => uninstallSkill({ ...context, toolId })),
    async read({ toolId, file }) {
      const sources = await skillAction(() => loadInstalledSkillToolSources(context));
      const source = sources.find(entry => entry.id === toolId);
      if (!source?.readFile) throw new Refusal('not_found', 'Enabled skill not found.');
      return source.readFile({}, { file });
    },
  };
}
