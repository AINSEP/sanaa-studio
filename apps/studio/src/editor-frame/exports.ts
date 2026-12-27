import type { EditorDocument } from '@sanaa/contracts';
import { assetName } from '../pages/library-model.js';
import type { Session } from '../shared/hooks.js';

type Host = Pick<Session, 'api' | 'invoke' | 'setSuccess'>;
type Export = { file: EditorDocument; t(key: string, values?: Record<string, string>): string; download?(file: EditorDocument): void };

/**
 * A file an embedded editor hands over instead of downloading it, such as an exported picture. It becomes a Library
 * item, or a normal download when the Library does not take its format.
 */
export async function keepExport(session: Host, { file, t, download = downloadFile }: Export) {
  const staged = await session.api.stage(new File([new Uint8Array(file.bytes)], file.name)).catch(() => undefined);
  const id = staged?.uploadId;
  const filed = id && await session.invoke('asset.import', { id, uploadId: id, name: assetName(file.name), folderId: null, distinct: true });
  if (filed) return session.setSuccess(t('Added {name} to the Library.', { name: (filed as { name?: string }).name ?? file.name }));
  download(file);
  session.setSuccess(t('Downloaded {name}.', { name: file.name }));
}

function downloadFile({ name, bytes }: EditorDocument) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  const link = document.createElement('a');
  Object.assign(link, { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
