import { Button } from '@jini-ai/ui-kit/react';
import { flushSync } from 'react-dom';
import { Fields } from '../shared/controls.js';
import { EmptyState } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import type { Session } from '../shared/hooks.js';
import { useAddressTab } from '../shell/address.js';
import { usePageMenu } from '../shell/page-slots.js';
import { BrandFrame } from './BrandFrame.js';
import { useFonts } from './fonts-model.js';
import { ReadError } from '../shared/read-error.js';

type Model = ReturnType<typeof useFonts>;
export function FontsPage({ session, useFontsHook = useFonts }: { session: Session; useFontsHook?: typeof useFonts }) {
  const model = useFontsHook(session);
  const [tab, select] = useAddressTab({ route: '/brand', key: 'view', ids: ['installed', 'catalog'], initial: 'catalog' });
  usePageMenu({ file: [{ id: 'fonts.import', label: model.t('Import font…'), run: () => chooseFontFile(() => select('installed')) }] });
  return <Tabs label="Font views" tabs={[
    { id: 'installed', label: 'Installed fonts', icon: 'download-2-line', count: model.all?.length },
    { id: 'catalog', label: 'Font catalog', icon: 'search-line' },
  ]} active={tab} onSelect={select} layout={({ list, panels }) =>
    <BrandFrame active="fonts" tools={list}>
      <ReadError reads={model.failures}/>
      {panels}
    </BrandFrame>
  }>{tab === 'installed' ? <Installed model={model}/> : <Catalog model={model}/>}</Tabs>;
}

/** The file field is on the Installed tab, so show that first and open its chooser while the click still counts. */
function chooseFontFile(show: () => void) {
  flushSync(show);
  const field = document.querySelector<HTMLInputElement>('[data-agent-element="font-file"]');
  field?.focus();
  field?.click();
}

function Installed({ model }: { model: Model }) {
  const { t, installed, after } = model;
  return <div className="panel type-panel">
    <div><h2>{t('Installed fonts')}</h2><p>{t('Available offline for Canvas and Brand Kit.')}</p></div>
    <Fields button="Import font" primary onSubmit={model.importLocal}>
      <label>{t('Local font file')}<input type="file" name="font" accept=".ttf,.otf" required data-agent-element="font-file"/></label>
    </Fields>
    {installed?.items.length === 0 && <EmptyState icon="font-size" title="No fonts installed on this page." detail="Import a local font or install a family from the catalog."/>}
    <ul className="type-list">{installed?.items.map(font => <li key={font.id}>
      <span><strong>{font.name}</strong> <small>{font.source.license ?? t('Local file · license not recorded')}</small></span>
      <Button variant="secondary" agentHandle={'font-remove-' + font.id} disabled={model.busy} onPress={() => model.remove(font.id)}>{t('Remove font')}</Button>
    </li>)}</ul>
    <div className="toolbar">
      {after && <Button variant="secondary" agentHandle="font-installed-first" onPress={() => model.page(undefined)}>{t('First page')}</Button>}
      {installed?.next && <Button variant="secondary" agentHandle="font-installed-next" onPress={() => model.page(installed.next)}>{t('Next page')}</Button>}
    </div>
  </div>;
}

function Catalog({ model }: { model: Model }) {
  const { t, search, all } = model;
  const keys = new Set(all?.flatMap(font => font.source.kind === 'catalog' ? [font.source.key] : []));
  return <div className="panel type-panel">
    <div><h2>{t('Google Fonts')}</h2><p>{t('Find an open font family to install for offline use.')}</p></div>
    <Fields button="Search fonts" onSubmit={model.find}>
      <label>{t('Font family')}<input name="query" maxLength={160} data-agent-element="font-query"/></label>
    </Fields>
    <CatalogStatus model={model}/>
    <ul className="type-list">{search?.items.map(family => <li key={family.key}>
      <span><strong>{family.name}</strong> <small>{family.license}</small></span>
      <Button variant="secondary" agentHandle={'font-install-' + family.key} disabled={model.busy || keys.has(family.key)} onPress={() => model.install(family.key)}>
        {keys.has(family.key) ? t('Installed') : t('Install family')}
      </Button>
    </li>)}</ul>
    <CatalogPager model={model}/>
  </div>;
}

function CatalogPager({ model }: { model: Model }) {
  const { t, search } = model;
  return <div className="toolbar">
      {model.offset > 0 && <Button variant="secondary" agentHandle="font-catalog-previous" onPress={() => model.browse(Math.max(0, model.offset - 12))}>{t('Previous page')}</Button>}
    {search?.next && <Button variant="secondary" agentHandle="font-catalog-next" onPress={() => model.browse(search.next!)}>{t('Next page')}</Button>}
  </div>;
}

function CatalogStatus({ model }: { model: Model }) {
  const { t, search } = model;
  if (!search) return model.searching ? <p role="status">{t('Loading font catalog…')}</p> : null;
  if (search.status === 'offline') return <p role="status">{t('The catalog is offline. You can still import and use local fonts.')}</p>;
  return <>
    {search.status === 'cached' && <p role="status">{t('Showing cached results. Downloads need a connection.')}</p>}
    {search.items.length === 0 && <p>{t('No matching families.')}</p>}
  </>;
}
