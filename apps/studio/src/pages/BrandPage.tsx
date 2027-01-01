import { Button } from '@jini-ai/ui-kit/react';
import { RemixIcon } from '@jini-ai/ui';
import { useRef, useState, type RefObject } from 'react';
import type { Session } from '../shared/hooks.js';
import { EmptyState, IndexIntro } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { Fields } from '../shared/controls.js';
import { useAddressTab } from '../shell/address.js';
import { usePageMenu } from '../shell/page-slots.js';
import { BrandFrame } from './BrandFrame.js';
import { useBrand } from './brand-model.js';
import { ReadError } from '../shared/read-error.js';

type Model = ReturnType<typeof useBrand>;

export function BrandPage({ session, useBrandHook = useBrand }: { session: Session; useBrandHook?: typeof useBrand }) {
  const model = useBrandHook(session);
  const { current } = model;
  const creator = useRef<HTMLDetailsElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  useBrandMenus({ model, creator, editor });
  return <BrandFrame active="kit" actions={<div className="toolbar brand-header-tools">
    <BrandList model={model}/>
    <NewBrand model={model} creator={creator}/>
  </div>}>
    <ReadError reads={model.failures}/>
    {current ? <BrandDetails key={current.id} model={model} editor={editor}/>
      : <EmptyState icon="palette-line" title="Choose or create a brand kit" detail="Save your visual identity and make it available on the Canvas."/>}
  </BrandFrame>;
}

/** File and Edit reach the same controls the page shows. */
function useBrandMenus({ model, creator, editor }: {
  model: Model; creator: RefObject<HTMLDetailsElement | null>; editor: RefObject<HTMLDivElement | null>;
}) {
  const { t, current } = model;
  const create = () => {
    if (!creator.current) return;
    creator.current.open = true;
    creator.current.querySelector('input')?.focus();
  };
  usePageMenu({
    file: [
      { id: 'brand.new', label: t('New brand…'), run: create },
      { id: 'brand.save', label: t('Save brand kit'), disabled: !current, run: () => editor.current?.closest('form')?.requestSubmit() },
    ],
    edit: [{ id: 'brand.delete', label: t('Delete brand kit'), disabled: !current, run: () => model.remove() }],
  });
}

/** Keyed by the open kit, so creating one (which opens it) closes the box and clears the name. */
function NewBrand({ model, creator }: { model: Model; creator: RefObject<HTMLDetailsElement | null> }) {
  const { t } = model;
  return <details key={model.current?.id} ref={creator} className="workspace-disclosure brand-create">
    <summary className="button-primary"><RemixIcon name="add-line" size={16}/>{t('New brand')}</summary>
    <div className="panel workspace-popover">
      <Fields button="Create brand" primary onSubmit={model.create}>
        <label>{t('Brand name')}<input name="name" required maxLength={160} data-agent-element="brand-name"/></label>
      </Fields>
    </div>
  </details>;
}

function BrandList({ model }: { model: Model }) {
  const { t, kits, activeId, selection, current } = model;
  const entries = current && !kits.some(kit => kit.id === current.id) ? [current, ...kits] : kits;
  if (!entries.length) return null;
  return <div className="toolbar brand-switcher">
      <label><span className="brand-switcher-label">{t('Choose a brand kit')}</span><select value={selection ?? ''} onChange={event => model.select(event.currentTarget.value)}>
        {!selection && <option value="">{t('Choose…')}</option>}
        {entries.map(kit => <option key={kit.id} value={kit.id}>{kit.name}{kit.id === activeId ? ' · ' + t('Active') : ''}</option>)}
      </select></label>
      {model.after && <Button variant="secondary" agentHandle="brand-first-page" onPress={() => model.page(undefined)}>{t('First page')}</Button>}
      {model.next && <Button variant="secondary" agentHandle="brand-next-page" onPress={() => model.page(model.next)}>{t('Next page')}</Button>}
  </div>;
}

function BrandDetails({ model, editor }: { model: Model; editor: RefObject<HTMLDivElement | null> }) {
  const [tab, setTab] = useAddressTab({ route: '/brand', key: 'view', ids: ['identity', 'assets'], initial: 'identity' });
  // Keep the uncontrolled fields mounted across our own saves. A different kit or an
  // outside revision still needs fresh defaults, but a slow reply must not erase newer typing.
  const [local, setLocal] = useState<{ first: number; last: number }>();
  const revision = model.current?.revision ?? 0;
  const first = local && revision >= local.first && revision <= local.last ? local.first : revision;
  const save = async (data: FormData) => {
    const saved = await model.save(data);
    if (saved) setLocal({ first, last: saved.revision });
  };
  return <Fields key={first} button="Save brand kit" primary onSubmit={save}>
    <div className="brand-editor" ref={editor}>
      <Tabs label="Brand kit sections" tabs={[
        { id: 'identity', label: 'Brand identity', icon: 'palette-line' },
        { id: 'assets', label: 'Logos and fonts', icon: 'font-size' },
      ]} active={tab} onSelect={setTab}
        layout={({ list, panels }) => <>{list}<BrandStatus model={model}/>{panels}</>}
        renderPanel={id => id === 'identity' ? <BrandIdentity model={model}/> :
          <div className="panel type-panel">
            <IndexIntro title="Kit assets" detail="Choose a logo and set the primary typeface for this brand."/>
            <BrandAssets model={model}/>
          </div>}/>
    </div>
  </Fields>;
}

function BrandStatus({ model }: { model: Model }) {
  const { t, current: kit, activeId } = model;
  if (!kit) return null;
  const active = kit.id === activeId;
  return <div className="panel brand-overview">
    <div className="section-heading">
      <h2>{kit.name}</h2>
      {active && <span className="status-badge" title={t('The active kit is available when you style layers on Canvas.')}>{t('Active')}</span>}
    </div>
    <div className="toolbar">
      <Button variant="secondary" agentHandle="brand-toggle-active" onPress={() => model.toggle(active ? null : kit.id)}>{active ? t('Clear active brand') : t('Set active brand')}</Button>
      <button type="button" onClick={model.remove} className="button-danger">{t('Delete brand kit')}</button>
    </div>
  </div>;
}

function BrandIdentity({ model }: { model: Model }) {
  const { current: kit, t } = model;
  if (!kit) return null;
  return <div className="panel type-panel"><IndexIntro title="Visual identity" detail="Use named palette colors to keep designs consistent."/><BrandSwatches model={model}/>
      <label>{t('Brand name')}<input name="name" defaultValue={kit.name} required maxLength={160} data-agent-element="brand-edit-name"/></label>
      <label>{t('Voice and tone')}<textarea name="voice" rows={3} maxLength={4000} defaultValue={kit.voice} data-agent-element="brand-voice"/></label>
      <label>{t('Palette (name = #RRGGBB, one per line)')}
        <textarea name="palette" rows={4} defaultValue={kit.palette.map(item => item.name + ' = ' + item.color).join('\n')} data-agent-element="brand-palette"/>
      </label>
  </div>;
}

function BrandAssets({ model }: { model: Model }) {
  const { t, current: kit } = model;
  if (!kit) return null;
  const logos = options(model.images, kit.logos);
  const fonts = options(model.fonts, kit.fonts);
  return <>
    <label>{t('Library logos')}<select name="logos" multiple defaultValue={kit.logos} data-agent-element="brand-logos">
      {logos.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></label>
    <label>{t('Default brand font')}<select name="primary" defaultValue={kit.fonts[0] ?? ''} data-agent-element="brand-primary-font">
      <option value="">{t('Choose…')}</option>{fonts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></label>
    <label>{t('Additional brand fonts')}<select name="fonts" multiple defaultValue={kit.fonts.slice(1)} data-agent-element="brand-fonts">
      {fonts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></label>
  </>;
}

function BrandSwatches({ model }: { model: Model }) {
  const { current: kit, api, images, t } = model;
  return <div className="brand-swatches">
    {kit?.palette.map(item => <span key={item.name}><i style={{ backgroundColor: item.color }}/>{item.name} <small>{item.color}</small></span>)}
    {kit?.logos.map(id => <img key={id} alt={images.find(item => item.id === id)?.name ?? t('Brand logo')} src={api.assetUrl(id)}/>)}
  </div>;
}

function options(available: { id: string; name: string }[], linked: string[]) {
  return [...available, ...linked.filter(id => !available.some(item => item.id === id)).map(id => ({ id, name: id }))];
}
