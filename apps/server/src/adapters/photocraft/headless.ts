import { mkdir, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { atStep } from '@sanaa/craft/catalog';
import type { CraftRun } from '@sanaa/craft/ports';
import type { ExportFormat } from '@sanaa/photocraft/contracts';
import { type Confinement } from '../craft/confined.js';
import { redactor } from '../craft/files.js';
import { callTool, runSession, type HeadlessCall } from '../craft/headless.js';
import { photoProtocol } from './program.js';
import { checkOutput, extension, stageSource, type Size } from './files.js';

export type HeadlessRequest = CraftRun<ExportFormat>;

/**
 * Run any commands through `photocraft-cli mcp --headless`, where PhotoCraft's automation guard refuses commands that
 * use ambient file paths. The program reads only `in/` (the staged source), writes only `out/`, and has `home/` as its
 * HOME, TMPDIR parent and working directory, all inside job staging. The launch runs inside `confinement.sandbox`,
 * which enforces those folders and denies the network at the OS level, and is killed when it outgrows its memory or
 * disk budget. Steps run in order, then the first document is exported flattened; stdin is closed and the process
 * group is killed if it lingers. A guard refusal, an unknown command or a rejected parameter refuses as
 * `invalid_input` with PhotoCraft's message; a crash or broken protocol is an incident. `output` holds each step's
 * text result with the job's, the engine's and the home folder's paths redacted.
 */
export async function runHeadless(command: string, request: HeadlessRequest, confinement: Confinement): Promise<Size & { output: string[] }> {
  const staging = dirname(request.output);
  const folders = { input: join(staging, 'in'), output: join(staging, 'out'), home: join(staging, 'home') };
  const source = 'source.' + extension(request.source.mime);
  const result = 'result.' + request.format;
  try {
    for (const folder of [folders.input, folders.output, join(folders.home, 'tmp')]) await mkdir(folder, { recursive: true, mode: 0o700 });
    await stageSource(request.source, join(folders.input, source));
    const redact = await redactor([[staging, '<job>'], [dirname(command), '<engine>'], [homedir(), '~']]);
    const texts = await runSession({ command, folders, signal: request.signal, confinement, protocol: photoProtocol, commands: request.steps.length }, call => script(call, { request, source, result }));
    request.signal.throwIfAborted();
    const size = await checkOutput(join(folders.output, result), request.format);
    await rename(join(folders.output, result), request.output);
    return { ...size, output: texts.map(redact) };
  } finally {
    await Promise.all(Object.values(folders).map(folder => rm(folder, { recursive: true, force: true })));
  }
}

/** The conversation: check the engine, open the source, run each step, export document 0 as one flattened image. */
async function script(call: HeadlessCall, { request, source, result }: { request: HeadlessRequest; source: string; result: string }) {
  await tool(call, { name: 'doc_open', arguments: { path: source } }, 'Opening the image');
  const total = request.steps.length + 1;
  const texts: string[] = [];
  for (const [index, step] of request.steps.entries()) {
    texts.push(await tool(call, { name: 'command_run', arguments: { id: step.command, params: step.params } }, 'Step ' + (index + 1) + ' (' + step.command + ')')
      .catch((error: unknown) => { throw atStep(error, step.command); }));
    request.progress((index + 1) / total);
  }
  await tool(call, { name: 'doc_export', arguments: { path: result, format: request.format, index: 0 } }, 'Export');
  return texts;
}


const tool = (call: HeadlessCall, input: { name: string; arguments: object }, label: string) =>
  callTool(call, { ...input, label }, photoProtocol);
