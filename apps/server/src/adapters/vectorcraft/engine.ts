import { Refusal, type CraftRelease } from '@sanaa/contracts';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import type { VectorEdit, VectorInspect } from '@sanaa/vectorcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';

const inputExtensions: Readonly<Record<string, string>> = {
  'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
const outputMimes = { svg: 'image/svg+xml', png: 'image/png', pdf: 'application/pdf' } as const;
const exportReply = z.object({ warnings: z.array(z.unknown()).optional() });
type Inspection = ReturnType<typeof inspectionResult>;
type Source = Parameters<EngineSession['stage']>[0]['source'];

export function createVectorcraftEngine({ release, ...options }: EngineOptions & { release: CraftRelease }) {
  const protocol = pinnedProtocol({ label: 'VectorCraft', release, prefix: ['--safe-mode'] });
  return createDocumentEngine<VectorEdit, VectorInspect, Inspection>({
    options, program: { release, protocol, command: { tool: 'command_run', key: 'id' } },
    async inspect({ sources, input }, session) {
      const path = await stageArtwork(session, sources[0]);
      return session.run(async commands => {
        await openArtwork(commands, path);
        const text = commands.redact(await commands.command({ command: 'document.inspect', params: input }, 'Inspect artwork'));
        engineJson(text);
        return inspectionResult(text);
      });
    },
    async edit({ sources, plan, signal, progress }, session) {
      const source = await stageArtwork(session, sources[0]);
      const { options } = plan.input;
      const extension = options.format;
      const file = { path: session.output('result.' + extension), mime: outputMimes[extension], extension, key: 'artwork' };
      const { texts, notices } = await session.run(async commands => {
        await openArtwork(commands, source);
        const texts = plan.steps.length ? await runSteps({ steps: plan.steps, signal, progress }, commands) : undefined;
        const reply = await commands.command({ command: 'document.export', params: { ...options, path: file.path } }, 'Export artwork');
        const { warnings } = engineJson(commands.redact(reply), exportReply);
        const notices = warnings?.length ? ['VectorCraft reported warnings while exporting this artwork. Review the saved result.'] : [];
        return { texts, notices };
      });
      return { files: [file], texts, notices };
    },
  });
}

async function stageArtwork(session: EngineSession, source: Source | undefined) {
  const extension = source && inputExtensions[source.mime];
  if (!source || !extension) throw new Refusal('invalid_input', 'Choose a Library SVG, PDF, PNG, JPEG or WebP asset.');
  return session.stage({ source, name: 'source.' + extension });
}

type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];

async function openArtwork(commands: Commands, path: string) {
  const text = await commands.command({ command: 'document.open', params: { path } }, 'Open artwork');
  engineJson(commands.redact(text));
}
