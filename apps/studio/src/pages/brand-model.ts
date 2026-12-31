import { useInstalledFonts } from '../shared/font-reads.js';
import { useLibraryAssets } from '../shared/library-reads.js';
import { useState, type SetStateAction } from 'react';
import { useT } from '@jini-ai/ui';
import { brand, brandFields, brandList, type Asset, type Brand, type FontRecord } from '@sanaa/contracts';
import { field } from '../shared/controls.js';
import { usePageContext, type Session, useReadState, type ReadState } from '../shared/hooks.js';

export function useBrand(session: Session, useTHook = useT) {
  const t = useTHook();
  const { api, stamp } = session;
  const [picked, select] = useState('');
  const [removed, setRemoved] = useState<string>();
  const [after, page] = useState<string>();
  const catalogRead = useReadState({ api, stamp, id: 'brand.list', args: JSON.stringify({ after }), schema: brandList }), catalog = catalogRead.value;
  const kits: Brand[] = catalog?.items ?? [];
  const selection = selectedKit(picked, catalog, removed);
  const currentRead = useReadState({ api, stamp, id: 'brand.get', args: JSON.stringify({ id: selection }), schema: brand, enabled: !!selection }), current: Brand | undefined = currentRead.value;
  const assets = useBrandAssets({ api, stamp });
  usePageContext({ api, route: '/brand', selected: current ? [current.id] : [], visible: kits.map(kit => kit.id),
    scope: { brandId: current?.id } });
  return { t, current, kits, ...assets, select, selection, activeId: catalog?.activeId, api, after, page, next: catalog?.next, failures: [catalogRead, currentRead, ...assets.failures],
    ...brandCommands({ session, current, select, t, setRemoved }) };
}

function selectedKit(picked: string, catalog?: ReturnType<typeof brandList.parse>, removed?: string) {
  return [picked, catalog?.activeId, catalog?.items[0]?.id].find(id => !!id && id !== removed) || '';
}

function brandCommands(input: { session: Session; current?: ReturnType<typeof brand.parse>; select(update: SetStateAction<string>): void; setRemoved(update: SetStateAction<string | undefined>): void; t: ReturnType<typeof useT> }) {
  const { session: { invoke, setNotice }, current, select, setRemoved, t } = input;
  return {
    async create(data: FormData) {
      const result = brand.safeParse(await invoke('brand.create', { id: crypto.randomUUID(), name: field(data, 'name'),
        logos: [], palette: [], fonts: [], voice: '' }));
      if (result.success) select(result.data.id);
    },
    async save(data: FormData) {
      if (!current) return;
      const changes = brandFields.safeParse(serialize(data));
      if (!changes.success) { setNotice(brandFault(changes.error.issues[0]!, t)); return; }
      const result = await invoke('brand.update', { id: current.id, revision: current.revision, changes: changes.data });
      return brand.safeParse(result).data;
    },
    toggle: (id: string | null) => invoke('brand.set_active', { id }),
    async remove() {
      if (!current) return;
      const deleted = current.id;
      const result = await invoke('brand.delete', { id: deleted, revision: current.revision });
      if (removedId(result) === deleted) { select(previous => previous === deleted ? '' : previous); setRemoved(deleted); }
      return result;
    },
  };
}

/** Says which field `brandFields` refused. */
function brandFault({ path: [name, index], code }: { path: PropertyKey[]; code: string }, t: (key: string) => string) {
  if (name === 'name') return t('Enter a brand kit name of up to 160 characters, then save again.');
  if (name === 'logos') return t('Choose up to 240 logos, then save again.');
  if (name === 'fonts') return t('Choose up to 240 fonts, then save again.');
  if (name === 'voice') return t('Shorten the voice and tone text to 4,000 characters, then save again.');
  if (code === 'too_big' && index === undefined) return t('Use up to 240 named colors, then save again.');
  return t('Enter named colors as name = #RRGGBB, one per line.');
}

function removedId(result: unknown) {
  return typeof result === 'object' && result !== null && 'id' in result ? result.id : undefined;
}

function serialize(data: FormData) {
  const palette = field(data, 'palette').split('\n').filter(line => line.trim()).map(line => {
    const at = line.lastIndexOf('=');
    if (at < 0) return { name: '', color: line.trim() };
    return { name: line.slice(0, at).trim(), color: line.slice(at + 1).trim() };
  });
  const primary = field(data, 'primary');
  const fonts = data.getAll('fonts').map(String).filter(id => id !== primary);
  if (primary) fonts.unshift(primary);
  return { name: field(data, 'name'), voice: field(data, 'voice'), logos: data.getAll('logos').map(String), palette, fonts };
}

function useBrandAssets({ api, stamp }: Pick<Session, 'api' | 'stamp'>): { images: Asset[]; fonts: FontRecord[]; failures: ReadState<unknown>[] } {
  const imagesRead = useLibraryAssets({ api, stamp, kind: 'image' }), images = imagesRead.value?.items ?? [];
  const fontsRead = useInstalledFonts({ api, stamp }), fonts = fontsRead.value?.items ?? [];
  return { images, fonts, failures: [imagesRead, fontsRead] };
}
