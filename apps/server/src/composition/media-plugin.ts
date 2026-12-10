import { readFile } from 'node:fs/promises';
import baseManifest from '@jini-ai/agent-plugins/ffmpeg-transcode' with { type: 'json' };
import { defineTool, Refusal, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

const base = z.object({ extensions: z.object({ jini: z.object({ id: z.string(), summary: z.string() }) }) });
const overlay = z.strictObject({ id: z.string(), extends: z.string(), capabilities: z.array(z.string()), guidance: z.array(z.string()) });
const request = z.strictObject({ id: z.string().min(1).max(100) });
const pluginRisk = { load_agent_plugin: 'read' } satisfies Record<string, Risk>;

export async function mountMediaPlugin(path?: string) {
  const manifest = base.parse(baseManifest).extensions.jini;
  const config = path ? overlay.parse(JSON.parse(await readFile(path, 'utf8'))) : undefined;
  if (config && config.extends !== manifest.id) throw new Error('Bundled media plugin overlay identifies a different parent manifest.');
  return { derived: pluginRisk, tools: [
    defineTool({
      id: 'load_agent_plugin', usageNotes: "Use the installed manifest ID shown in the example, not the command name.", risk: 'read', input: request, example: { id: manifest.id },
      description: 'Load built-in native video provider guidance before working with FFmpeg jobs.',
      keywords: ['ffmpeg', 'plugin', 'clip editing', 'video jobs'],
      run: ({ id }) => {
        if (id !== manifest.id && id !== config?.id) throw new Refusal('not_found', 'That built-in provider is not installed.');
        return { id: config?.id ?? manifest.id, parent: manifest.id, summary: manifest.summary,
          capabilities: config?.capabilities ?? ['media-transcode'],
          guidance: config?.guidance ?? ['Check media.ffmpeg.status, select a library asset and poll the action by job ID.'] };
      },
    }),
  ] };
}
