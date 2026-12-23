import { Refusal, requireFound, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { engineJson, engineOutput } from '@sanaa/craft/output';
import { effectFormats, type EffectEdit, type EffectFormat, type EffectInspection, type EffectRead } from '@sanaa/effectcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';
import { applyingSettings } from './settings.js';

const extensions = new Map([['video/mp4', 'mp4'], ['video/quicktime', 'mov'], ['video/webm', 'webm']]);
const imported = z.object({ items: z.array(z.number()).default([]), errors: z.array(z.string()).default([]) });
const effects = z.array(z.object({ id: z.string(), name: z.string() }));

export function createEffectcraftEngine(options: EngineOptions & { release: CraftRelease }) {
  const { release } = options;
  return createDocumentEngine<EffectEdit, EffectRead, EffectInspection, EffectFormat>({
    options, program: {
      release,
      protocol: {
        ...pinnedProtocol({ release, label: 'EffectCraft' }),
        args: ({ input, output }) => ['mcp', '--automation-read-root', input, '--automation-write-root', output],
      },
      command: { tool: 'command_run', key: 'id' },
    },
    edit: render, inspect: readEffects, read: readEffects,
  });
}

async function readEffects({ input }: Pick<DocumentWork<EffectRead>, 'input'>, session: EngineSession): Promise<EffectInspection> {
  return session.run(async commands => {
    const step = { command: 'effect.list', params: input.filter === undefined ? {} : { filter: input.filter } };
    const text = commands.redact(await commands.command(step));
    engineJson(text, effects);
    const [result] = engineOutput([step], [text], { stepBytes: 64 * 1024, totalBytes: 64 * 1024 });
    return { effects: result?.text ?? '' };
  });
}

async function render(work: DocumentEdit<EffectEdit, EffectFormat>, session: EngineSession) {
  const { plan } = work;
  const source = requireFound(work.sources[0], 'Choose a Library video.');
  const extension = extensions.get(source.mime);
  if (!extension) throw new Refusal('invalid_input', 'EffectCraft needs a Library MP4, MOV or WebM video.');
  const path = await session.stage({ source, name: 'source.' + extension });
  const format = effectFormats[plan.format];
  const output = session.output('result.' + format.extension);
  const texts = await session.run(async commands => {
    const reply = await commands.command({ command: 'file.import', params: { paths: [path], newComp: true } });
    const result = engineJson(commands.redact(reply), imported);
    if (!result.items.length || result.errors.length) {
      throw new Refusal('invalid_input', result.errors[0]?.slice(0, 600) ?? 'EffectCraft could not import the Library video.');
    }
    const texts = await runSteps({ ...work, steps: plan.steps }, applyingSettings(commands));
    await commands.command({ command: 'renderQueue.add', params: { ...plan.input, format: plan.format, output } });
    await commands.command({ command: 'renderQueue.render', params: { wait: true } });
    return texts;
  });
  return { files: [{ ...format, key: 'render', path: output }], texts };
}
