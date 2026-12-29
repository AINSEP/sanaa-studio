import { readFile } from 'node:fs/promises';
import baseManifest from '@jini-ai/agent-plugins/ffmpeg-transcode' with { type: 'json' };
import { defineTool, Refusal, type Risk } from '@sanaa/contracts';
import { publishedInstaller } from '@sanaa/ffmpeg/releases';
import { z } from 'zod';
import { bundledSkills } from '../adapters/agent-plugins/bundled-skills.js';

const base = z.object({ extensions: z.object({ jini: z.object({ id: z.string(), summary: z.string() }) }) });
const overlay = z.object({ id: z.string(), extends: z.string(), capabilities: z.array(z.string()), guidance: z.array(z.string()) });
const request = z.strictObject({ id: z.string().min(1).max(100), skill: z.string().optional() });
const pluginRisk = { load_agent_plugin: 'read' } satisfies Record<string, Risk>;

async function mediaGuidance(path?: string) {
  const manifest = base.parse(baseManifest).extensions.jini;
  const config = path ? overlay.parse(JSON.parse(await readFile(path, 'utf8'))) : undefined;
  if (config && config.extends !== manifest.id) throw new Error('Bundled media plugin overlay identifies a different parent manifest.');
  return {
    id: config?.id ?? manifest.id, parent: manifest.id, summary: manifest.summary,
    installer: publishedInstaller,
    capabilities: config?.capabilities ?? ['media-transcode'],
    guidance: config?.guidance ?? ['Check media.ffmpeg.status, select a library asset and poll the action by job ID.'],
  };
}

export async function mountMediaPlugin(path?: string, skillsRoot?: string) {
  const loadSkill = skillsRoot && bundledSkills(skillsRoot);
  const media = await mediaGuidance(path);
  return { derived: pluginRisk, tools: [
    defineTool({
      id: 'load_agent_plugin', usageNotes: "Use the bundled plugin ID. Omit skill to get that plugin’s default guidance.", risk: 'read', input: request, example: { id: media.parent },
      description: 'Load one Sanaa Studio or Craft module skill, or load built-in native FFmpeg video provider guidance and capabilities before running video jobs.\nUse when: Choosing a Craft module, learning one module, finding a workspace feature or preparing an FFmpeg video job.\nDon\'t use when: Checking whether FFmpeg/ffprobe binaries are installed (use media.ffmpeg.status instead) or running a video edit (use video.trim, video.concat, or video.transcode instead).\nArguments: id (bundled plugin ID) and optional skill (skill name). Use sanaa/sanaa-studio for workspace help or sanaa/craft-modules for the router. Pass the lowercase module name as skill to load that playbook only.\nReturns: The selected skill and its guidance, or FFmpeg provider metadata, guidance and installer (release tag, FFmpeg version, license, and platform archives with URLs and SHA-256).\nSide effects: None; reads bundled plugin content.\nFails when: not_found if the plugin ID or requested skill is unavailable; invalid_input if id is empty or over 100 chars.\nExample requests: "load the built-in video editing provider instructions"; "show me the FFmpeg plugin capabilities and guidance".',
      keywords: ['studio help', 'craft editing skills', 'ffmpeg', 'video provider', 'plugin guidance', 'clip editing', 'video jobs'],
      run: async ({ id, skill }) => {
        const bundled = loadSkill && await loadSkill({ id, skill });
        if (bundled) return bundled;
        if (id !== media.parent && id !== media.id) throw new Refusal('not_found', 'That built-in provider is not installed.');
        return media;
      },
    }),
  ] };
}
