import { readFile } from 'node:fs/promises';
import baseManifest from '@jini-ai/agent-plugins/ffmpeg-transcode' with { type: 'json' };
import { defineTool, Refusal, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import { bundledSkills } from '../adapters/agent-plugins/bundled-skills.js';

const base = z.object({ extensions: z.object({ jini: z.object({ id: z.string(), summary: z.string() }) }) });
const overlay = z.object({ id: z.string(), extends: z.string(), capabilities: z.array(z.string()), guidance: z.array(z.string()) });
const request = z.strictObject({ id: z.string().min(1).max(100), skill: z.string().optional() });
const pluginRisk = { load_agent_plugin: 'read' } satisfies Record<string, Risk>;

export async function mountMediaPlugin(path?: string, skillsRoot?: string) {
  const loadSkill = skillsRoot && bundledSkills(skillsRoot);
  const manifest = base.parse(baseManifest).extensions.jini;
  const config = path ? overlay.parse(JSON.parse(await readFile(path, 'utf8'))) : undefined;
  if (config && config.extends !== manifest.id) throw new Error('Bundled media plugin overlay identifies a different parent manifest.');
  return { derived: pluginRisk, tools: [
    defineTool({
      id: 'load_agent_plugin', usageNotes: "Use the installed manifest ID shown in the example, not the command name.", risk: 'read', input: request, example: { id: manifest.id },
      description: 'Load one Sanaa Studio or Craft module skill, or load built-in native FFmpeg video provider guidance and capabilities before running video jobs.\nUse when: Preparing to run FFmpeg video operations and needing the installed media provider\'s workflow rules and capability list.\nDon\'t use when: Checking whether FFmpeg/ffprobe binaries are installed (use media.ffmpeg.status instead) or running a video edit (use video.trim, video.concat, or video.transcode instead).\nArguments: id (bundled plugin ID) and optional skill (skill name). Use sanaa/sanaa-studio for workspace help or sanaa/craft-modules with the lowercase module name for an editing playbook.\nReturns: Object with id, parent, summary, capabilities (string array), and guidance (string array of operational instructions).\nSide effects: None; read-only lookup of the bundled provider manifest.\nFails when: not_found if id does not match the installed manifest or overlay ID; invalid_input if id is empty or over 100 chars.\nExample requests: "load the built-in video editing provider instructions"; "show me the FFmpeg plugin capabilities and guidance".',
      keywords: ['studio help', 'craft editing skills', 'ffmpeg', 'video provider', 'plugin guidance', 'clip editing', 'video jobs'],
      run: async ({ id, skill }) => {
        const bundled = loadSkill && await loadSkill({ id, skill });
        if (bundled) return bundled;
        if (id !== manifest.id && id !== config?.id) throw new Refusal('not_found', 'That built-in provider is not installed.');
        return { id: config?.id ?? manifest.id, parent: manifest.id, summary: manifest.summary,
          capabilities: config?.capabilities ?? ['media-transcode'],
          guidance: config?.guidance ?? ['Check media.ffmpeg.status, select a library asset and poll the action by job ID.'] };
      },
    }),
  ] };
}
