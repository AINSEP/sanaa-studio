import { setPluginEnabled } from '@jini-ai/plugins/host';
import { defineTool, empty, Refusal } from '@sanaa/contracts';
import { z } from 'zod';
import { pluginActivations } from '../../adapters/sql/plugin-activations.js';
import { clock, pluginRuntime, workspaceId } from './runtime.js';

const target = z.strictObject({ pluginId: z.literal('word-count') });
const example = { pluginId: 'word-count' } as const;

export async function openPlugins(root: string) {
  const storage = pluginActivations(root);
  const runtime = pluginRuntime(storage.repo);
  const close = async () => { try { await runtime.dispose({}); } finally { storage.close(); } };
  try {
    await runtime.attachEnabledPluginsAtBoot();
    return { tools: management(runtime, storage.repo), close };
  } catch (error) { await close(); throw error; }
}

function management(runtime: ReturnType<typeof pluginRuntime>, repo: ReturnType<typeof pluginActivations>['repo']) {
  const key = { workspaceId, ...example };
  async function toggle(enabled: boolean) {
    await setPluginEnabled({ deps: { clock, repo, discovery: await runtime.discoverPlugins(),
      onEnabled: runtime.onPluginEnabled, onDisabled: runtime.onPluginDisabled }, input: { ...key, enabled } });
    return { ...example, enabled };
  }
  return [
    defineTool({ id: 'plugins.list', description: 'List installed Studio runtime plugins.',
      input: empty, example: {}, risk: 'read', run: async () => (await repo.listAll()).map(({ pluginId, version, enabled }) => ({ pluginId, version, enabled })) }),
    defineTool({ id: 'plugins.install', description: 'Activate the bundled Word Count caption plugin.',
      input: target, example, risk: 'write', run: () => toggle(true) }),
    defineTool({ id: 'plugins.set_enabled', description: 'Switch an installed Studio plugin on or off.',
      input: target.extend({ enabled: z.boolean() }), example: { ...example, enabled: false }, risk: 'write',
      run: async ({ enabled }) => {
        if (!await repo.getActivation(key)) throw new Refusal('not_found', 'Install the plugin first.');
        return toggle(enabled);
      } }),
    defineTool({ id: 'plugins.check', description: 'Preview Word Count on a caption without saving it.',
      input: target.extend({ text: z.string().max(64000) }), example: { ...example, text: 'Title slide' }, risk: 'read',
      run: async ({ pluginId, text }) => {
        const entry = { workspaceId, ext: {}, bodyJson: { type: 'text', text } };
        const result = await runtime.previewPluginBeforeSave(pluginId, entry);
        if (!result) throw new Refusal('unavailable', 'Enable Word Count before previewing a caption.');
        return result;
      } }),
    defineTool({ id: 'plugins.remove', description: 'Remove Word Count from the installed plugins.',
      input: target, example, risk: 'irreversible', approval: 'always', approvalLabel: 'Remove plugin',
      approvalSubject: () => ({ sentence: 'Remove Word Count from Studio?', values: {}, covers: ['pluginId'] }),
      run: async () => { await repo.deleteActivation(key); runtime.onPluginDisabled(key.pluginId); return { removed: true }; } }),
  ];
}
