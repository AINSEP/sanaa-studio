import { Refusal, type Asset, type ModuleAsset } from '@sanaa/contracts';
import type { EngineSession } from '../craft/document.js';

const extensions: Partial<Record<Asset['mime'], string>> = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/aiff': 'aiff',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
};

export async function stageFilmSource({ source, stage, basename }: { source: ModuleAsset; stage: EngineSession['stage']; basename: string }) {
  const extension = extensions[source.mime];
  if (!extension) throw new Refusal('invalid_input', 'FilmCraft cannot open this Library media format.');
  return stage({ source, name: basename + '.' + extension });
}
