import { rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { CraftRelease } from '@sanaa/contracts';
import type { CraftRun } from '@sanaa/craft/ports';
import type { ExportFormat } from '@sanaa/photocraft/contracts';
import { documentSession, runSteps } from '../craft/document.js';
import type { EngineLauncher } from '../craft/engine.js';
import { photoDiscovery, photoProtocol } from './program.js';
import { checkOutput, photoSource, type Size } from './files.js';

export type HeadlessRequest = CraftRun<ExportFormat>;

/**
 * Run any commands through `photocraft-cli mcp --headless`, where PhotoCraft's automation guard refuses commands that
 * use ambient file paths, in the shared Craft document session: staging, sandbox, budgets, version check, step errors
 * and redaction are the same as for every other engine. The first document is exported flattened. `output` holds each
 * step's redacted text result, and only the result stays in the job's staging folder.
 */
export async function runHeadless(launch: EngineLauncher, release: CraftRelease, request: HeadlessRequest): Promise<Size & { output: string[] }> {
  const { signal, format, steps } = request;
  const { source, name } = photoSource(request.source);
  const staging = dirname(request.output);
  const program = { release, protocol: photoProtocol, acceptsVersion: photoDiscovery(release).acceptsVersion };
  try {
    const session = await documentSession({ directory: staging, signal, diskBytes: launch.limits?.diskBytes });
    await session.stage({ source, name });
    const result = session.output('result.' + format);
    const output = await session.run({ launch, program: { ...program, command: { tool: 'command_run', key: 'id' } }, commands: steps.length }, async commands => {
      await commands.tool('doc_open', { path: name }, 'Opening the image');
      const texts = await runSteps(request, commands);
      await commands.tool('doc_export', { path: basename(result), format, index: 0 }, 'Export');
      return texts;
    });
    signal.throwIfAborted();
    const size = await checkOutput({ path: result, format, validate: session.validate });
    await rename(result, request.output);
    return { ...size, output };
  } finally {
    await Promise.all(['in', 'out', 'home'].map(folder => rm(join(staging, folder), { recursive: true, force: true })));
  }
}
