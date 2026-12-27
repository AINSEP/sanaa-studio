import { readFile, stat, writeFile } from 'node:fs/promises';
import { studioLimits, linkedAsset, Refusal, type ModuleAsset, type ModuleServices, type ProjectDocument, type ProjectItem } from '@sanaa/contracts';
import { otio } from '@sanaa/project-formats';
import type { EngineSession } from '../craft/document.js';
import { stageFilmSource } from './sources.js';

export async function stageProject(input: { session: EngineSession; source: ModuleAsset | undefined; read: ModuleServices['library']['read'] }) {
  const { session: { stage }, source, read } = input;
  if (source?.mime === 'application/x-craft-project') {
    const path = await stage({ source, name: 'source.fcproj', native: 'filmcraft' });
    return { path, native: true };
  }
  if (source?.mime !== 'application/vnd.otio+json') throw new Refusal('invalid_input', 'Choose a Library FilmCraft or OpenTimelineIO project.');
  if ((await stat(source.path)).size > studioLimits.projectTextBytes) throw new Refusal('invalid_input', 'The project file exceeds 32 MiB.');
  const path = await stage({ source, name: 'source.otio' });
  const document = otio.read(await readFile(path, 'utf8'));
  const linkedIds = [...new Set(document.tracks.flatMap(track => track.items.flatMap(item => item.kind === 'clip' ? [linkedId(item)] : [])))];
  const paths = await stageLinks({ stage, linkedIds, read });
  await writeFile(path, otio.write(rewriteProject(document, paths)));
  return { path, native: false };
}

function linkedId(item: ProjectItem) {
  const id = linkedAsset(item.metadata);
  if (!id) throw new Refusal('invalid_input', 'Link every OpenTimelineIO clip to a Library asset before exporting.');
  return id;
}

async function stageLinks({ stage, linkedIds, read }: { stage: EngineSession['stage']; linkedIds: string[]; read: ModuleServices['library']['read'] }) {
  const paths = new Map<string, string>();
  for (const [index, id] of linkedIds.entries()) {
    const asset = await read(id);
    paths.set(id, await stageFilmSource({ source: asset, stage, basename: 'media-' + (index + 1) }));
  }
  return paths;
}

function rewriteProject(document: ProjectDocument, paths: ReadonlyMap<string, string>): ProjectDocument {
  return { ...document, tracks: document.tracks.map(track => ({ ...track, items: track.items.map(item => {
    if (item.kind === 'gap') return item;
    const targetUrl = paths.get(linkedId(item));
    if (!targetUrl) throw new Refusal('invalid_input', 'A linked Library asset is missing.');
    return { ...item, reference: { ...item.reference, targetUrl } };
  }) })) };
}
