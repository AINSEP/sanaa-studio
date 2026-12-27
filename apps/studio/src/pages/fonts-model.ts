import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { catalogResult, fontBytesLimit, fontList } from '@sanaa/contracts';
import { useInstalledFonts } from '../shared/font-reads.js';
import { field } from '../shared/controls.js';
import { invokeFailureNotice, usePageContext, type Session, useReadState } from '../shared/hooks.js';

export function useFonts(session: Session, useTHook = useT) {
  const t = useTHook();
  const { api, stamp, invoke } = session;
  const [query, setQuery] = useState('');
  const [offset, browse] = useState(0);
  const [after, page] = useState<string>();
  const [busy, working] = useState(false);
  const installedRead = useReadState({ api, stamp, id: 'fonts.list', args: JSON.stringify({ after }), schema: fontList }), installed = installedRead.value;
  const all = useInstalledFonts({ api, stamp }).value?.items;
  const searchRead = useReadState({ api, stamp, id: 'fonts.search', args: JSON.stringify({ query, offset, limit: 12 }), schema: catalogResult }), search = searchRead.value;
  const visible = installed?.items.map(item => item.id) ?? [];
  usePageContext({ api, route: '/fonts', selected: [], visible });
  async function run(action: () => Promise<unknown>) {
    working(true);
    try { await action(); } finally { working(false); }
  }
  return { failures: [installedRead, searchRead], searching: searchRead.loading, t, installed, all, search, after, page, offset, browse, busy,
    find: (data: FormData) => { setQuery(field(data, 'query')); browse(0); },
    install: (key: string) => run(() => invoke('fonts.install', { id: crypto.randomUUID(), key })),
    remove: (id: string) => run(() => invoke('fonts.remove', { id })),
    importLocal: (data: FormData) => run(() => importFile({ session, file: data.get('font'), t })),
  };
}

async function importFile({ session, file, t }: { session: Session; file: FormDataEntryValue | null; t: (key: string) => string }) {
  if (!(file instanceof File) || file.size > fontBytesLimit || !/\.(ttf|otf)$/i.test(file.name)) {
    session.setNotice(t('Choose a TTF or OTF file under 256 MiB.'));
    return;
  }
  const staged = await session.api.stage(file, { kind: 'font' }).catch(error => {
    // A coded error carries what the server or upload check said; anything else never reached the server.
    session.setNotice(error instanceof Error && 'code' in error ? error.message : invokeFailureNotice(error, t));
  });
  if (!staged) return;
  const { invoke } = session;
  await invoke('fonts.install', { id: crypto.randomUUID(), ...staged });
}
