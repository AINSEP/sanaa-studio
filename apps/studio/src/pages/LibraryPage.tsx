import { Button } from '@jini-ai/ui-kit/react';
import { OpenInEditor, type EditorRoute } from '../editor-frame/index.js';
import { useContext, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type RefObject } from 'react';
import { acceptedMime, craftInterchange, craftProjectExtensions, mediaKindOf, psdMime, type Asset } from '@sanaa/contracts';
import { RemixIcon } from '@jini-ai/ui';
import { IconButton } from '@jini-ai/ui-kit/react';
import { assetUrl } from '../shared/api.js';
import { Fields, field, SelectEntity } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { importItemId, type MenuItem } from '../shell/menus.js';
import { PageActive, PageControls, usePageMenu, useRightColumn } from '../shell/page-slots.js';
import { useLibrary } from './library-model.js';
import { MediaViewer, previewSource, VideoPlayer, viewable } from './library-viewer.js';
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
type Ref<T> = RefObject<T | null>;

// Only where there is a page to style: the tests load this module in Node, which cannot import a stylesheet.
if (typeof document !== 'undefined') void import('./library-page.css');

type Props = { session: Session; useLibraryHook?: typeof useLibrary; editors?: readonly EditorRoute[]; openRoute?(path: string): void };

export function LibraryPage({ session, useLibraryHook = useLibrary, editors = [], openRoute = () => undefined }: Props) {
  const model = useLibraryHook(session);
  const { t, counts } = model;
  const tabs = mediaTabs.map(tab => ({ ...tab, count: counts?.[tab.id] }));
  const picker = useRef<HTMLInputElement>(null);
  const folders = useRef<HTMLDetailsElement>(null);
  const newFolder = useRef<HTMLDetailsElement>(null);
  usePageMenu(libraryMenus(model, { browse: () => picker.current?.click(), newFolder: () => openNewFolder(folders, newFolder) }));
  const selected = model.assets?.items.find(asset => asset.id === model.selected);
  const column = useRightColumn();
  // One click on a card opens the file and selects it. This is the way to its details, opening the column where it is folded away.
  const showDetails = (id: string) => { model.select(id); column.show('controls'); };
  const { viewing, view, close } = useViewer(selected);
  return <><Tabs label="Media views" tabs={tabs} active={model.tab} onSelect={model.setTab} layout={({ list, panels }) =>
    <WorkspaceFrame>
      <section className="page library-page">
        <PageHeader title="Media" subtitle="Browse, organize and reuse your studio assets." tabs={list}
          actions={<><SearchForm model={model}/>{!model.trash && <MediaImport model={model} input={picker}/>}</>}/>
        <div className="with-side-list">
          <FolderColumn model={model} host={folders} newFolder={newFolder}/>
          <div className="media-shelf">
            <ReadError reads={model.failures}/>
            {panels}
          </div>
        </div>
        <PageControls label="Item details">
          {selected ? <AssetActions key={selected.id + selected.name} asset={selected} model={model}
            actions={asset => <OpenInEditor asset={asset} editors={editors} session={session} openRoute={openRoute}/>}/>
            : <p className="muted">{t('Select an item to see its details here.')}</p>}
        </PageControls>
      </section>
    </WorkspaceFrame>
  }><AssetGrid model={model} details={showDetails} view={view}/></Tabs>
    {viewing && <MediaViewer key={viewing.id} asset={viewing} t={t} onClose={close}/>}</>;
}

/** Navigation can hide the Library without unmounting it. Drop the open file so its player leaves the page. */
function useViewer(selected?: Asset) {
  const active = useContext(PageActive);
  const [id, setId] = useState<string>();
  const viewing = active && selected?.id === id ? selected : undefined;
  if (id !== undefined && !viewing) setId(undefined);
  return { viewing, view: (asset: Asset) => setId(asset.id), close: () => setId(undefined) };
}

/** File and Edit entries: the same actions as the page's own buttons, off where those are not offered. */
export function libraryMenus(model: Model, run: { browse(): void; newFolder(): void }): { file: MenuItem[]; edit: MenuItem[] } {
  const { t, trash } = model;
  const none = !model.assets?.items.some(asset => asset.id === model.selected);
  return {
    file: [
      { id: importItemId, label: t('Import media…'), run: run.browse, disabled: trash },
      { id: 'library.new-folder', label: t('New folder…'), run: run.newFolder, disabled: trash },
    ],
    edit: [trash ? { id: 'library.restore', label: t('Restore asset'), run: model.restore, disabled: none }
      : { id: 'library.trash', label: t('Move to Trash'), run: model.discard, disabled: none }],
  };
}

function SearchForm({ model }: { model: Model }) {
  const { t } = model;
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    model.setQuery(field(new FormData(event.currentTarget), 'query'));
  };
  return <form role="search" className="media-search" onSubmit={search}>
    <input aria-label={t('Search by name')} name="query" type="search" enterKeyHint="search" placeholder={t('Search media…')}
      onChange={event => { if (model.query && !event.currentTarget.value) model.setQuery(''); }}/>
  </form>;
}

function MediaImport({ model, input }: { model: Model; input: Ref<HTMLInputElement> }) {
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

function openNewFolder(column: Ref<HTMLDetailsElement>, form: Ref<HTMLDetailsElement>) {
  if (column.current) column.current.open = true;
  if (!form.current) return;
  form.current.open = true;
  form.current.querySelector('input')?.focus();
}

/** Rem width under which `.with-side-list` stacks, so the folder list starts collapsed there. */
const stackedBelow = 32;

/** The folder list is open beside the grid and a collapsed menu above it where there is no room for both. */
function useCollapsingColumn(column: Ref<HTMLDetailsElement>) {
  useEffect(() => {
    const frame = column.current?.parentElement;
    if (!frame) return;
    let narrow: boolean | undefined;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width;
      if (!width) return;
      const next = width <= stackedBelow * parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (next !== narrow && column.current) {
        column.current.open = !next;
        column.current.toggleAttribute('data-stacked', next);
      }
      narrow = next;
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [column]);
}

function FolderColumn({ model, host, newFolder }: { model: Model; host: Ref<HTMLDetailsElement>; newFolder: Ref<HTMLDetailsElement> }) {
  const { t, folders, folderId } = model;
  useCollapsingColumn(host);
  const picked = folders.find(folder => folder.id === folderId);
  const pick = (id?: string) => {
    model.chooseFolder(id);
    const column = host.current;
    if (!column?.hasAttribute('data-stacked')) return;
    column.open = false;
    column.querySelector('summary')?.focus();
  };
  return <details className="side-list folder-column" ref={host} open>
    <summary><RemixIcon name="folder-line" size={16}/>{t('Folders')}<span>{picked?.name ?? t('All folders')}</span>
      <RemixIcon name="arrow-down-s-line" size={15}/></summary>
    <FolderButtons model={model} pick={pick}/>
    {!model.trash && folders.length > 0 && <FolderForms model={model}/>}
    {!model.trash && <details className="workspace-disclosure folder-create" ref={newFolder}>
      <summary><RemixIcon name="add-line" size={16}/>{t('New folder')}</summary>
      <Fields button="Create" onSubmit={model.createFolder}>
        <label>{t('Name')}<input name="name" required maxLength={160}/></label>
        <SelectEntity name="parentId" label="Parent folder" values={folders} optional/>
      </Fields>
    </details>}
  </details>;
}

function FolderButtons({ model, pick }: { model: Model; pick(id?: string): void }) {
  const { t, folders, folderId } = model;
  return <div className="folder-list">
    <button type="button" aria-pressed={!folderId} onClick={() => pick()}>
      <RemixIcon name="folder-open-line" size={16}/>{t('All folders')}
    </button>
    {folders.map(folder => <button type="button" key={folder.id} aria-pressed={folder.id === folderId}
      data-nested={!!folder.parentId} title={folder.name} onClick={() => pick(folder.id)}>
      <RemixIcon name={folder.parentId ? 'corner-down-right-line' : 'folder-line'} size={16}/><span>{folder.name}</span>
    </button>)}
  </div>;
}

type CardActions = { details(id: string): void; view(asset: Asset): void };

function AssetGrid({ model, details, view }: { model: Model } & CardActions) {
  const { t, assets } = model;
  return <div className="library-results">
    {assets ? <MediaResults model={model} details={details} view={view}/> : model.loading && <p className="panel muted" role="status">{t('Loading media…')}</p>}
    {model.after && <Button variant="secondary" agentHandle="library-first-page" onPress={() => model.page(undefined)}>{t('First page')}</Button>}
    {assets?.next && <Button variant="secondary" agentHandle="library-next-page" onPress={() => model.page(assets.next)}>{t('Next page')}</Button>}
  </div>;
}

function MediaResults({ model, details, view }: { model: Model } & CardActions) {
  if (model.assets?.items.length) return <div className="media-grid">
    {model.assets.items.map(asset => <AssetCard key={asset.id} asset={asset} model={model} details={details} view={view}/>)}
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

function AssetCard({ asset, model, details, view }: { asset: Asset; model: Model } & CardActions) {
  const { t } = model;
  const selected = model.selected === asset.id;
  // A file in the Trash is not served, so there is nothing to open.
  const opens = !model.trash && viewable(asset);
  const choose = () => { model.select(asset.id); if (opens) view(asset); };
  return <div className="media-item">
    <button type="button" className="media-card" data-agent-element={'asset-' + asset.id} aria-pressed={selected}
      aria-haspopup={opens ? 'dialog' : undefined} onClick={choose}>
      <AssetPreview asset={asset} trashed={model.trash}/>
      <strong title={asset.name}>{asset.name}</strong><small>{fileType(asset, t)} · {Math.ceil(asset.bytes / 1024)} KiB</small>
    </button>
    <IconButton className="media-details" label={t('Details of {name}', { name: asset.name })} title={t('Details')}
      agentHandle={'library-details-' + asset.id} onPress={() => details(asset.id)}><RemixIcon name="information-line" size={16}/></IconButton>
  </div>;
}

export function AssetPreview({ asset, trashed }: { asset: Asset; trashed: boolean }) {
  const kind = mediaKindOf(asset.mime);
  return <span className="media-preview" data-artboard={asset.provenance?.operation === 'canvas.export.png'}>
    <RemixIcon name={previewIcons[kind]} size={26}/>
    {!trashed && <PreviewMedia {...previewSource(asset)}/>}
    {!trashed && kind === 'video' && <span className="media-play-mark" aria-hidden="true"><RemixIcon name="play-fill" size={20}/></span>}
  </span>;
}

function PreviewMedia({ kind, url }: ReturnType<typeof previewSource>) {
  if (kind === 'image' || kind === 'vector') return <img src={url} alt="" loading="lazy"/>;
  if (kind === 'video') return <video src={url} muted playsInline preload="metadata" aria-hidden="true"/>;
  return null;
}

function fileType(asset: Asset, t: Model['t']) {
  if (asset.mime === 'image/svg+xml') return 'SVG';
  if (asset.mime === 'application/x-craft-project') return t('Craft project');
  if (asset.mime === 'audio/mp4') return 'M4A';
  if (asset.mime === psdMime) return 'PSD';
  return asset.mime.split('/').at(-1)?.toUpperCase();
}

function AssetActions({ asset, model, actions }: { asset: Asset; model: Model; actions(asset: Asset): ReactNode }) {
  const { t } = model;
  return <div className="item-actions">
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
  if (kind === 'video') return <VideoPlayer asset={asset}/>;
  if (kind === 'audio') return <audio src={url} controls preload="metadata" aria-label={asset.name}/>;
  if (kind === 'document' || kind === 'project' || kind === 'vector') return <a href={url} download={asset.name}>{t('Download file')}</a>;
  return null;
}
