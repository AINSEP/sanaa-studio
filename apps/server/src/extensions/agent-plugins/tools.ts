import { docsExample } from './example.js';
import { defineTool, empty, type Invocation } from '@sanaa/contracts';
import { z } from 'zod';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const target = z.strictObject({ pluginId: z.string().max(64).regex(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/) });
const install = z.strictObject({ archiveBase64: z.string().min(1), sha256: digest });
const toggle = target.extend({ enabled: z.boolean() });
const removal = target.extend({ archiveDigests: z.array(digest).min(1) });
const skillRead = target.extend({ skill: z.string().min(1), file: z.string().min(1).optional() });
const example = { pluginId: 'review' };
const exampleDigest = '0'.repeat(64);

type Plugin = z.output<typeof target> & { archiveDigests: readonly string[]; version: string | null; description: string | null; enabled: boolean; skills: readonly string[] };
export type AgentPlugins = {
  list(): Promise<readonly Plugin[]>;
  install(input: z.output<typeof install>): Promise<{ pluginId: string; digest: string; enabled: boolean }>;
  setEnabled(input: z.output<typeof toggle>, caller: Invocation['caller']): Promise<z.output<typeof toggle>>;
  remove(input: z.output<typeof removal>): Promise<{ pluginId: string; removedDigests: readonly string[] }>;
  read(input: z.output<typeof skillRead>): Promise<{ text: string; files: readonly string[]; note?: string }>;
};

export function agentPluginTools(plugins: AgentPlugins) {
  return { tools: [
    defineTool({ id: 'agent_plugins.install_example', description: 'Install Microsoft Learn documentation access without contacting the service.',
      input: empty, example: {}, risk: 'write', run: async () => plugins.install(await docsExample()) }),
    defineTool({ id: 'agent_plugins.list', description: 'List uploaded agent plugins with status, skill names and installed archive digests.',
      input: empty, example: {}, risk: 'read', run: () => plugins.list() }),
    defineTool({ id: 'agent_plugins.install', description: 'Install an agent plugin ZIP archive with its SHA-256 checksum.',
      input: install, example: { archiveBase64: 'UEs=', sha256: exampleDigest }, risk: 'write', run: input => plugins.install(input) }),
    defineTool({ id: 'agent_plugins.set_enabled', description: 'Turn an installed agent plugin on or off.',
      input: toggle, example: { ...example, enabled: true }, risk: 'write', run: (input, { caller }) => plugins.setEnabled(input, caller) }),
    defineTool({ id: 'agent_plugins.remove', approvalLabel: 'Delete agent plugin',
      approvalSubject: ({ pluginId, archiveDigests }) => ({
        sentence: 'Delete the agent plugin {name} and its {count} selected archives?',
        values: { name: pluginId, count: archiveDigests.length }, covers: ['pluginId', 'archiveDigests'],
      }), description: 'Remove an agent plugin and the installed archives selected from agent_plugins.list. Requires owner approval.',
      input: removal, example: { ...example, archiveDigests: [exampleDigest] }, risk: 'irreversible', approval: 'always', run: input => plugins.remove(input) }),
    defineTool({ id: 'agent_plugins.read_skill', description: 'Read a skill in an enabled agent plugin, or read one of its listed supporting files.',
      input: skillRead, example: { ...example, skill: 'review' }, risk: 'read', run: input => plugins.read(input) }),
  ] };
}
