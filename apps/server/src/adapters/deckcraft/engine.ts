import { pptxMime, Refusal, requireFound, type CraftRelease, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEdit, DocumentWork } from '@sanaa/craft/document';
import { engineJson, inspectionResult } from '@sanaa/craft/output';
import { pdfOptions, type DeckEdit, type DeckFormat, type DeckInspection } from '@sanaa/deckcraft/contracts';
import { z } from 'zod';
import { createDocumentEngine, runSteps, type EngineSession } from '../craft/document.js';
import type { EngineOptions } from '../craft/engine.js';
import { pinnedProtocol } from '../craft/pinned.js';
import { insertPicture } from './picture.js';

const nativeMime = 'application/x-craft-project';
const formats = { pptx: pptxMime, deckcraft: nativeMime, pdf: 'application/pdf' } as const;
const pictureExtensions: Partial<Record<ModuleAsset['mime'], string>> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
};
const documentSummary = z.object({ slides: z.array(z.unknown()) });
const exportOptions = pdfOptions.strip();

export function createDeckcraftEngine(options: EngineOptions & { release: CraftRelease }) {
  const { release } = options;
  return createDocumentEngine<DeckEdit, undefined, DeckInspection, DeckFormat>({
    options, program: {
      release,
      protocol: {
        ...pinnedProtocol({ release, label: 'DeckCraft' }),
        args: ({ input, output }) => ['mcp', '--automation-read-root', input, '--automation-write-root', output],
        catalog: { name: 'list_commands', arguments: {} },
      },
      command: { tool: 'run_command', key: 'command' },
    },
    edit, inspect,
  });
}

function stageDeck(source: ModuleAsset, session: EngineSession) {
  if (source.mime === pptxMime) return session.stage({ source, name: 'source.pptx' });
  if (source.mime === nativeMime) return session.stage({ source, name: 'source.deckcraft', native: 'deckcraft' });
  throw new Refusal('invalid_input', 'Choose a Library PowerPoint or DeckCraft presentation.');
}

async function stagePicture(source: ModuleAsset | undefined, session: EngineSession) {
  const picture = requireFound(source, 'Choose a Library picture.');
  const extension = pictureExtensions[picture.mime];
  if (!extension) throw new Refusal('invalid_input', 'Choose a Library PNG, JPEG, WebP or GIF picture.');
  return { path: await session.stage({ source: picture, name: 'picture.' + extension }), name: picture.name };
}

async function inspect(work: DocumentWork<undefined>, session: EngineSession): Promise<DeckInspection> {
  const source = requireFound(work.sources[0], 'Choose a Library presentation.');
  const path = await stageDeck(source, session);
  const inspection = await session.run(async commands => {
    await commands.command({ command: 'file.open', params: { path } });
    const text = commands.redact(await commands.command({ command: 'document.inspect', params: {} }));
    engineJson(text, documentSummary);
    return inspectionResult(text).text;
  });
  return { assetId: source.assetId, inspection };
}

/** `slide.new` without `at` goes after the current slide, which is the first one in a deck just opened. */
async function atTheEnd(steps: DocumentEdit<DeckEdit>['plan']['steps'], { command, redact }: Parameters<Parameters<EngineSession['run']>[0]>[0]) {
  if (steps.every(step => step.params['at'] !== undefined)) return steps;
  const { slides } = engineJson(redact(await command({ command: 'document.inspect', params: {} })), documentSummary);
  return steps.map(step => ({ ...step, params: { at: slides.length, ...step.params } }));
}

async function edit(work: DocumentEdit<DeckEdit, DeckFormat>, session: EngineSession) {
  const source = requireFound(work.sources[0], 'Choose a Library presentation.');
  const path = await stageDeck(source, session);
  const { plan } = work;
  const format = plan.format === 'pdf' ? 'pdf' : source.mime === pptxMime ? 'pptx' : 'deckcraft';
  const output = session.output('result.' + format);
  const picture = plan.input.picture && await stagePicture(work.sources[1], session);
  const texts = await session.run(async commands => {
    await commands.command({ command: 'file.open', params: { path } });
    const steps = plan.operation === 'deck.add_slide' ? await atTheEnd(plan.steps, commands) : plan.steps;
    const texts = await runSteps({ ...work, steps }, commands);
    // A new slide from `slide.new` is the current one, so a picture without a slide index lands on it.
    if (picture) await insertPicture(commands, { ...picture, ...plan.input.picture });
    if (format === 'pdf') {
      await commands.command({ command: 'file.export', params: { ...exportOptions.parse(plan.input), path: output, format } });
    } else {
      await commands.command({ command: 'file.saveAs', params: { path: output, format } });
    }
    return texts;
  });
  return { files: [{ path: output, key: 'presentation', mime: formats[format], extension: format,
    native: format === 'deckcraft' ? format : undefined }], texts };
}
