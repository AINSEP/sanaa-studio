import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { catalogResult, fontBytesLimit, fontList } from '@sanaa/contracts';
import { field } from '../shared/controls.js';
import { usePageContext, useRead, type Session } from '../shared/hooks.js';

export function useFonts(session: Session, useTHook = useT) {
  const t = useTHook();
  const { api, stamp, invoke } = session;
  const [query, setQuery] = useState('');
  const [offset, browse] = useState(0);
  const [after, page] = useState<string>();
  const [busy, working] = useState(false);
  const installed = useRead({ api, stamp, id: 'fonts.list', args: JSON.stringify({ after }), schema: fontList });
  const search = useRead({ api, stamp, id: 'fonts.search', args: JSON.stringify({ query, offset, limit: 12 }), schema: catalogResult });
  const visible = installed?.items.map(item => item.id) ?? [];
  usePageContext({ api, route: '/fonts', selected: [], visible });
  async function run(action: () => Promise<unknown>) {
    working(true);
    try { await action(); } finally { working(false); }
  }
  return { t, installed, search, after, page, offset, browse, busy,
    find: (data: FormData) => { setQuery(field(data, 'query')); browse(0); },
    install: (key: string) => run(() => invoke('fonts.install', { id: crypto.randomUUID(), key })),
    remove: (id: string) => run(() => invoke('fonts.remove', { id })),
    importLocal: (data: FormData) => run(() => importFile({ session, file: data.get('font'), message: t('Choose a TTF or OTF file under 32 MiB.') })),
  };
}

async function importFile({ session, file, message }: { session: Session; file: FormDataEntryValue | null; message: string }) {
  if (!(file instanceof File) || file.size > fontBytesLimit || !/\.(ttf|otf)$/i.test(file.name)) {
    session.setNotice(message);
    return;
  }
  const staged = await session.api.stage(file, { kind: 'font' }).catch(() => undefined);
  if (!staged) { session.setNotice(message); return; }
  const { invoke } = session;
  await invoke('fonts.install', { id: crypto.randomUUID(), ...staged });
}
