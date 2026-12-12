import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CraftRelease } from '@sanaa/contracts';
import { z } from 'zod';
import { runConfined } from '../craft/confined.js';
import { type DiscoveryDescriptor } from '../craft/discovery.js';
import { createCraftEngine, type EngineLaunch, type EngineOptions } from '../craft/engine.js';
import type { MetadataCleaner } from '../craft/metadata.js';

const report = z.object({ steps: z.array(z.object({ result: z.array(z.unknown()) })) });
const pdfProbe = z.object({ pages: z.number().int().positive() });
const hidden = z.object({ categories: z.array(z.object({ category: z.string(), count: z.number().int().nonnegative() })) });
const launchMessages = {
  timeout: 'PdfCraft timed out.', overflow: 'PdfCraft produced too much output.', refused: 'PdfCraft could not read or clean the document.',
};
function pdfDiscovery(release: CraftRelease): DiscoveryDescriptor {
  return {
    release, label: 'PdfCraft', executable: 'pdfcraft-cli',
    acceptsVersion: version => version === release.version ? version : undefined,
    messages: {
      override: 'PdfCraft requires an absolute executable path.',
      missing: 'PdfCraft is unavailable.', overrideMissing: 'The configured PdfCraft executable could not be found.',
      notFile: 'The PdfCraft executable is not a regular file.', notExecutable: 'The PdfCraft file is not executable.',
      launch: 'PdfCraft could not start.', unsupported: () => 'Unexpected PdfCraft version.', versionRun: launchMessages,
    },
  };
}

/** PdfCraft is optional. Filing can keep the original and Library probes can omit the page count. */
export function createPdfFiles(options: EngineOptions, release: CraftRelease) {
  return createCraftEngine(options, pdfDiscovery(release), launch => ({
    async probe(path: string) {
      try {
        const run = pdfRunner(await launch());
        return pdfProbe.parse(JSON.parse(await run({ args: ['info', path], source: path })));
      } catch { return undefined; }
    },
    clean: (async input => stripPdf(input, pdfRunner(await launch()))) satisfies MetadataCleaner,
  }));
}

async function stripPdf({ source, output, directory }: Parameters<MetadataCleaner>[0], run: ReturnType<typeof pdfRunner>) {
  const script = join(directory, 'metadata.json');
  // A fresh 0.23.2 batch session assigns document 1 to its first open.
  const doc = 1;
  const open = { tool: 'doc_open', args: { path: source } };
  const info = { tool: 'doc_hidden_info', args: { doc } };
  const before = (await runScript({ run, script, steps: [open, info] }))[1];
  if (!hasMetadata(before)) return source;
  const clean = { tool: 'doc_remove_hidden', args: { doc, categories: ['metadata'] } };
  const save = { tool: 'doc_save', args: { doc, path: output } };
  const after = (await runScript({ run, script, steps: [open, clean, info, save] }))[2];
  if (hasMetadata(after)) throw new Error('PdfCraft left document metadata behind.');
  return output;
}

function hasMetadata(result: unknown) {
  return hidden.parse(result).categories.some(category => category.category === 'metadata' && category.count > 0);
}

function pdfRunner({ command, confinement }: EngineLaunch) {
  return ({ args, directory, source }: { args: string[]; directory?: string; source?: string }) => {
    const timeout = directory ? 120_000 : 15_000;
    const readable = [dirname(command), ...[directory, source].filter(path => path !== undefined)];
    return runConfined({
      command, args, cwd: directory, env: directory ? { HOME: directory, TMPDIR: directory } : undefined,
      timeout, signal: AbortSignal.timeout(timeout), label: 'PdfCraft', maxStdout: 1024 * 1024,
      messages: launchMessages,
    }, { readable, writable: directory ? [directory] : [] }, confinement);
  };
}

async function runScript({ run, script, steps }: { run: ReturnType<typeof pdfRunner>; script: string; steps: object[] }) {
  const directory = dirname(script);
  await writeFile(script, JSON.stringify(steps), { mode: 0o600 });
  const raw = await run({ args: ['run', '--script', script, '--root', directory, '--report'], directory });
  return report.parse(JSON.parse(raw)).steps.map(step => step.result[0]);
}
