import { OpenInEditor, type EditorRoute } from '../editor-frame/index.js';
import { useRef, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import { acceptedMime, craftInterchange, craftProjectExtensions, mediaKindOf, type Asset, type MediaKind } from '@sanaa/contracts';
import { RemixIcon } from '@jini-ai/ui';
import { assetUrl } from '../shared/api.js';
import { Fields, field, SelectEntity } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { useLibrary } from './library-model.js';
import { ReadError } from '../shared/read-error.js';

const mediaTabs = [
  { id: 'all', label: 'All', icon: 'grid-line' }, { id: 'images', label: 'Images', icon: 'image-line' },
  { id: 'videos', label: 'Videos', icon: 'film-line' }, { id: 'trash', label: 'Trash', icon: 'delete-bin-line' },
] as const;
const importFormats = [...acceptedMime.options.filter(mime => mime !== 'application/x-subrip'),
  '.otio', '.wav', '.mp3', '.aac', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aif', '.aiff', ...craftProjectExtensions,
  ...Object.values(craftInterchange).map(extension => '.' + extension)].join(',');
const previewIcons = { image: 'image-line', vector: 'image-line', video: 'film-line', audio: 'music-2-line', document: 'file-text-line', project: 'file-line' } as const;
type Model = ReturnType<typeof useLibrary>;

type Props = { session: Session; useLibraryHook?: typeof useLibrary; editors?: readonly EditorRoute[]; openRoute?(path: string): void };

export function LibraryPage({ session, useLibraryHook = useLibrary, editors = [], openRoute = () => undefined }: Props) {
  const model = useLibraryHook(session);
  const { t, counts } = model;
  const tabs = mediaTabs.map(tab => ({ ...tab, count: counts?.[tab.id] }));
  return <Tabs label="Media views" tabs={tabs} active={model.tab} onSelect={model.setTab} layout={({ list, panels }) =>
    <WorkspaceFrame>
      <section className="page library-page">
        <PageHeader eyebrow="Content" title="Media" subtitle="Browse, organize and reuse your studio assets." actions={!model.trash && <MediaImport model={model}/>}/>
        <ReadError reads={model.failures}/>
        {list}
        <FolderToolbar model={model}/>
        <div className="panel media-shelf">
          <div className="section-heading">
            <div><h2>{t(mediaTabs.find(tab => tab.id === model.tab)?.label ?? 'All')}</h2>
              <p>{t(model.trash ? 'Restore items you want to keep.' : 'Find the right asset for your next project.')}</p></div>
            <Fields button="Find" onSubmit={data => model.setQuery(field(data, 'query'))}>
              <input aria-label={t('Search by name')} name="query" type="search" placeholder={t('Search media…')}/>
            </Fields>
          </div>
          {panels}
        </div>
      </section>
    </WorkspaceFrame>
  }><AssetGrid model={model} actions={asset => <OpenInEditor asset={asset} editors={editors} session={session} openRoute={openRoute}/>}/></Tabs>;
}

function MediaImport({ model }: { model: Model }) {
  const input = useRef<HTMLInputElement>(null);
  const browse = () => input.current?.click();
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const data = new FormData();
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    data.set('file', file);
    event.currentTarget.value = '';
    void model.importFile(data);
  };
  return <>
    <input ref={input} name="file" type="file" hidden onChange={upload} accept={importFormats} data-agent-element="library.upload"/>
    <button type="button" className="button-primary icon-text" onClick={browse}><RemixIcon name="add-line" size={17}/>{model.t('Import media')}</button>
  </>;
}

function FolderToolbar({ model }: { model: Model }) {
  const { t, folders, folderId } = model;
  const menu = useRef<HTMLDetailsElement>(null);
  const picked = folders.find(folder => folder.id === folderId);
  const closeOnEscape = (event: KeyboardEvent<HTMLDetailsElement>) => {
    if (event.key !== 'Escape' || !menu.current?.open) return;
    event.preventDefault();
    menu.current.open = false;
    menu.current.querySelector('summary')?.focus();
  };
  const pick = (id?: string) => {
    model.chooseFolder(id);
    if (menu.current) menu.current.open = false;
    menu.current?.querySelector('summary')?.focus();
  };
  return <div className="folder-toolbar">
    <div className="folder-breadcrumb">
      <details className="workspace-disclosure" ref={menu} onKeyDown={closeOnEscape}>
        <summary><RemixIcon name="folder-line" size={16}/>{t('Folders')}<RemixIcon name="arrow-down-s-line" size={15}/></summary>
        <div className="panel workspace-popover">
          <div className="folder-list">
            <button type="button" aria-pressed={!folderId} onClick={() => pick()}>
              <RemixIcon name="folder-open-line" size={16}/>{t('All folders')}
            </button>
            {folders.map(folder => <button type="button" key={folder.id} aria-pressed={folder.id === folderId}
              data-nested={!!folder.parentId} title={folder.name} onClick={() => pick(folder.id)}>
              <RemixIcon name={folder.parentId ? 'corner-down-right-line' : 'folder-line'} size={16}/><span>{folder.name}</span>
            </button>)}
          </div>
          {!model.trash && folders.length > 0 && <FolderForms model={model}/>}
        </div>
      </details>
      <span aria-hidden="true">/</span><span>{picked?.name ?? t('All folders')}</span>
    </div>
    {!model.trash && <details className="workspace-disclosure folder-create">
      <summary><RemixIcon name="add-line" size={16}/>{t('New folder')}</summary>
      <div className="panel workspace-popover">
        <Fields button="Create" onSubmit={model.createFolder}>
          <label>{t('Name')}<input name="name" required maxLength={160}/></label>
          <SelectEntity name="parentId" label="Parent folder" values={folders} optional/>
        </Fields>
      </div>
    </details>}
  </div>;
}

function AssetGrid({ model, actions }: { model: Model; actions(asset: Asset): ReactNode }) {
  const { t, assets } = model;
  const selected = assets?.items.find(asset => asset.id === model.selected);
  return <div className="library-results">
    {assets ? <MediaResults model={model}/> : model.loading && <p className="panel muted" role="status">{t('Loading media…')}</p>}
    {model.after && <button type="button" onClick={() => model.page(undefined)}>{t('First page')}</button>}
    {assets?.next && <button type="button" onClick={() => model.page(assets.next)}>{t('Next page')}</button>}
    {selected && <AssetActions key={selected.id + selected.name} asset={selected} model={model} actions={actions}/>}
  </div>;
}

function MediaResults({ model }: { model: Model }) {
  if (model.assets?.items.length) return <div className="media-grid">
    {model.assets.items.map(asset => <AssetCard key={asset.id} asset={asset} model={model}/>)}
  </div>;
  if (model.query) return <EmptyState icon="search-line" title="No matching media" detail="Try a different search or folder."/>;
  if (model.trash) return <EmptyState icon="delete-bin-line" title="Trash is empty" detail="Items moved here can be restored."/>;
  return <EmptyState icon="image-add-line" title="No media here yet" detail="Import a file to start building your library."/>;
}

function FolderForms({ model }: { model: Model }) {
  const { t, folders } = model;
  return <details className="folder-forms"><summary>{t('Manage folders')}</summary>
    <Fields button="Rename folder" onSubmit={model.renameFolder}>
      <SelectEntity name="folderId" label="Folder" values={folders}/>
      <label>{t('New name')}<input name="name" required maxLength={160}/></label>
    </Fields>
    <Fields button="Move folder" onSubmit={model.moveFolder}>
      <SelectEntity name="folderId" label="Folder" values={folders}/>
      <SelectEntity name="parentId" label="Parent folder" values={folders} optional/>
    </Fields>
  </details>;
}

function AssetCard({ asset, model }: { asset: Asset; model: Model }) {
  return <button type="button" className="media-card" data-agent-element={'asset-' + asset.id} aria-pressed={model.selected === asset.id} onClick={() => model.select(asset.id)}>
    <AssetPreview asset={asset} trashed={model.trash}/>
    <strong title={asset.name}>{asset.name}</strong><small>{fileType(asset, model.t)} · {Math.ceil(asset.bytes / 1024)} KiB</small>
  </button>;
}

export function AssetPreview({ asset, trashed }: { asset: Asset; trashed: boolean }) {
  const kind = mediaKindOf(asset.mime);
  return <span className="media-preview" data-artboard={asset.provenance?.operation === 'canvas.export.png'}>
    <RemixIcon name={previewIcons[kind]} size={26}/>
    {!trashed && <PreviewMedia kind={kind} url={assetUrl(asset.id)}/>}
  </span>;
}

function PreviewMedia({ kind, url }: { kind: MediaKind; url: string }) {
  if (kind === 'image' || kind === 'vector') return <img src={url} alt="" loading="lazy"/>;
  if (kind === 'video') return <video src={url} muted playsInline preload="metadata" aria-hidden="true"/>;
  return null;
}

function fileType(asset: Asset, t: Model['t']) {
  if (asset.mime === 'image/svg+xml') return 'SVG';
  if (asset.mime === 'application/x-craft-project') return t('Craft project');
  if (asset.mime === 'audio/mp4') return 'M4A';
  return asset.mime.split('/').at(-1)?.toUpperCase();
}

function AssetActions({ asset, model, actions }: { asset: Asset; model: Model; actions(asset: Asset): ReactNode }) {
  const { t } = model;
  return <div className="panel item-actions">
    <h2>{asset.name}</h2>
    {!!asset.probe.width && !!asset.probe.height && <p className="mono">{asset.probe.width} × {asset.probe.height}</p>}
    {asset.provenance && <p>{t('Created with')} {asset.provenance.operation}</p>}
    {model.trash ? <button type="button" className="button-primary" onClick={model.restore}>{t('Restore asset')}</button> : <>
      <AssetPlayer asset={asset} t={t}/>
      {actions(asset)}
      <Fields button="Rename asset" onSubmit={model.rename}>
        <label>{t('New name')}<input name="name" defaultValue={asset.name} required maxLength={160}/></label>
      </Fields>
      <Fields button="Move asset" onSubmit={model.move}><SelectEntity name="folderId" label="Destination" values={model.folders} optional/></Fields>
      <button type="button" className="button-danger" onClick={model.discard}>{t('Move to Trash')}</button>
    </>}
  </div>;
}

function AssetPlayer({ asset, t }: { asset: Asset; t: Model['t'] }) {
  const kind = mediaKindOf(asset.mime);
  const url = assetUrl(asset.id);
  if (kind === 'audio') return <audio src={url} controls preload="metadata" aria-label={asset.name}/>;
  if (kind === 'document' || kind === 'project' || kind === 'vector') return <a href={url} download={asset.name}>{t('Download file')}</a>;
  return null;
}
