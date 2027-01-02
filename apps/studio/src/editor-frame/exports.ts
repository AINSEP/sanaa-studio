import type { EditorDocument } from '@sanaa/contracts';
import { assetName } from '../pages/library-model.js';
import { invokeFailureNotice, type Session } from '../shared/hooks.js';

type Host = Pick<Session, 'api' | 'invoke' | 'setNotice' | 'setSuccess'>;
type Export = { file: EditorDocument; t(key: string, values?: Record<string, string>): string; download?(file: EditorDocument): void };

/**
 * A file an embedded editor hands over instead of downloading it, such as an exported picture. It becomes a Library
 * item, or a normal download when that fails. The notice then keeps saying why it is not in the Library.
 */
export async function keepExport(session: Host, { file, t, download = downloadFile }: Export) {
  let id: string;
  try { id = (await session.api.stage(new File([new Uint8Array(file.bytes)], file.name))).uploadId; }
  catch (error) {
    download(file);
    return session.setNotice(stageFailure(error, t) + ' ' + t('Downloaded {name}.', { name: file.name }));
  }
  // `invoke` shows the refusal itself, so nothing is said after it.
  const filed = await session.invoke('asset.import', { id, uploadId: id, name: assetName(file.name), folderId: null, distinct: true });
  if (!filed) return download(file);
  session.setSuccess(t('Added {name} to the Library.', { name: (filed as { name?: string }).name ?? file.name }));
}

/** A coded error carries what the server or upload check said; anything else never reached the server. */
const stageFailure = (error: unknown, t: Export['t']) => error instanceof Error && 'code' in error ? error.message : invokeFailureNotice(error, t);

function downloadFile({ name, bytes }: EditorDocument) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  const link = document.createElement('a');
  Object.assign(link, { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
