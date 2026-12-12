import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { RemixIcon, useT } from '@jini-ai/ui';
import { isAccent, previewFromCss, type Swatch } from '@jini-ai/theming';
import { PageHeader, WorkspaceFrame, type Glyph } from '../shared/page-chrome.js';
import { fontChoices, uiFont } from '../themes/fonts.js';
import { localThemePolicy } from '../themes/custom-package.js';
import { schemePreferences, themeIds } from '../themes/preference.js';
import type { useAppearance } from '../themes/use-appearance.js';
import ember from '../themes/ember/manifest.json' with { type: 'json' };
import paper from '../themes/paper/manifest.json' with { type: 'json' };
import graphite from '../themes/graphite/manifest.json' with { type: 'json' };

type Appearance = ReturnType<typeof useAppearance>;
const designs = { ember, paper, graphite };
const modes = { light: ['Light', 'sun-line'], dark: ['Dark', 'moon-line'], system: ['System', 'computer-line'] } as const;

export function AppearancePage({ appearance }: { appearance: Appearance }) {
  const t = useT();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const guide = useRef<HTMLDetailsElement>(null);
  const showImport = () => {
    if (!guide.current) return;
    guide.current.open = true;
    guide.current.scrollIntoView({ block: 'nearest' });
    guide.current.querySelector('input')?.focus();
  };
  async function store(files: File[]) {
    setBusy(true);
    setFeedback('');
    try { await appearance.install(files); setFeedback(t('Design system installed.')); }
    catch (error) { setFeedback(error instanceof Error ? t(error.message) : t('The design system could not be saved.')); }
    finally { setBusy(false); }
  }
  const remove = () => {
    try { appearance.remove(); setFeedback(t('Design system removed.')); }
    catch { setFeedback(t('The design system could not be removed.')); }
  };
  return <WorkspaceFrame><section className="page appearance-page">
    <PageHeader eyebrow="Preferences" title="Appearance" subtitle="How Sanaa looks on this computer. Every change applies at once."/>
    <DesignSystems appearance={appearance} showImport={showImport} remove={remove}/>
    <div className="appearance-row"><ColorMode appearance={appearance}/><Accent appearance={appearance}/></div>
    <Typography appearance={appearance}/>
    <ImportGuide guide={guide} store={store} busy={busy} feedback={feedback}/>
  </section></WorkspaceFrame>;
}

function AppearancePanel({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  const t = useT();
  return <section className="panel appearance-panel">
    <header><h2>{t(title)}</h2>{detail && <p>{t(detail)}</p>}</header>
    {children}
  </section>;
}

function useThemeCarousel(hasCustom: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const refresh = () => setEdges({ start: node.scrollLeft <= 2, end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 2 });
    const observer = new ResizeObserver(refresh);
    observer.observe(node);
    node.addEventListener('scroll', refresh, { passive: true });
    refresh();
    return () => { node.removeEventListener('scroll', refresh); observer.disconnect(); };
  }, [hasCustom]);
  const step = (direction: number) => {
    const row = ref.current;
    if (!row) return;
    const distance = row.firstElementChild?.getBoundingClientRect().width ?? row.clientWidth;
    row.scrollBy({ left: direction * (distance + 12), behavior: 'smooth' });
  };
  return { ref, edges, step };
}

function DesignSystems({ appearance, showImport, remove }: { appearance: Appearance; showImport(): void; remove(): void }) {
  const t = useT();
  const { preference, change, custom } = appearance;
  const carousel = useThemeCarousel(!!custom);
  const preview = custom && (custom.preview ?? previewFromCss([custom.css], localThemePolicy));
  const back = () => carousel.step(-1);
  const forward = () => carousel.step(1);
  return <section className="panel appearance-panel">
    <header className="section-heading"><div><h2 id="appearance-design">{t('Design system')}</h2>
      <p>{t('Choose the palette and type that set the tone for your workspace.')}</p></div>
      <div className="appearance-carousel-buttons" hidden={carousel.edges.start && carousel.edges.end}>
        <button type="button" aria-label={t('Previous design systems')} disabled={carousel.edges.start} onClick={back}><RemixIcon name="arrow-left-s-line" size={18}/></button>
        <button type="button" aria-label={t('Next design systems')} disabled={carousel.edges.end} onClick={forward}><RemixIcon name="arrow-right-s-line" size={18}/></button>
      </div>
    </header>
    <div className="appearance-themes" ref={carousel.ref} role="radiogroup" aria-labelledby="appearance-design">
      {themeIds.map(theme => <div className="appearance-option-frame" key={theme}>
        <label className="appearance-option">
          <input type="radio" name="appearance-theme" aria-label={t(designs[theme].name)} checked={preference.theme === theme} onChange={() => change({ theme })}/>
          <DesignPreview theme={theme}/>
          <span className="appearance-option-name">{t(designs[theme].name)}</span>
          <small>{t(designs[theme].description)}</small>
        </label>
      </div>)}
      {custom && <div className="appearance-option-frame">
        <label className="appearance-option">
          <input type="radio" name="appearance-theme" aria-label={custom.name} checked={preference.theme === 'custom'} onChange={() => change({ theme: 'custom' })}/>
          <DesignPreview preview={preview}/>
          <span className="appearance-option-name">{custom.name}</span>
          <small>{custom.description || t('Imported from a local folder.')}</small>
        </label>
        <button type="button" onClick={remove}>{t('Remove imported design system')}</button>
      </div>}
      <div className="appearance-option-frame"><button type="button" className="appearance-add" aria-label={t(custom ? 'Replace imported design system' : 'Add design system')} onClick={showImport}>
        <RemixIcon name="add-line" size={21}/><span>{t(custom ? 'Replace imported design system' : 'Add design system')}</span>
        <small>{t('Import a folder from this computer.')}</small>
      </button></div>
    </div>
  </section>;
}

function DesignPreview({ theme, preview }: { theme?: typeof themeIds[number]; preview?: Record<'light' | 'dark', Swatch> }) {
  return <span className="appearance-preview" aria-hidden="true">
    {(['light', 'dark'] as const).map(scheme => {
      const swatch = preview?.[scheme];
      const style = swatch && { '--bg': swatch.bg, '--surface': swatch.surface, '--fg': swatch.text, '--highlight': swatch.accent, '--border': swatch.border } as CSSProperties;
      return <span key={scheme} className="theme-preview appearance-preview-half"
        data-preview-theme={theme} data-preview-scheme={scheme} style={style}>
        <span className="appearance-preview-rail"><i/><i/><i/></span>
        <span className="appearance-preview-card"><span>Ag</span><i/><i/></span>
      </span>;
    })}
  </span>;
}

function ColorMode({ appearance }: { appearance: Appearance }) {
  const t = useT();
  const { preference, change } = appearance;
  return <AppearancePanel title="Color mode" detail="Choose a mode or follow your system.">
    <div className="appearance-segments" role="radiogroup" aria-label={t('Color mode')}>
      {schemePreferences.map(scheme => <label key={scheme}>
        <input type="radio" name="color-mode" checked={preference.scheme === scheme} onChange={() => change({ scheme })}/>
        <RemixIcon name={modes[scheme][1] satisfies Glyph} size={17}/><span>{t(modes[scheme][0])}</span>
      </label>)}
    </div>
  </AppearancePanel>;
}

function Accent({ appearance }: { appearance: Appearance }) {
  const t = useT();
  const { preference, custom, scheme, change } = appearance;
  const [effective, setEffective] = useState('');
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => setEffective(readHighlight()));
    return () => cancelAnimationFrame(frame);
  }, [preference, custom, scheme]);
  const accent = preference.accent ?? effective;
  const changeAccent = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    if (isAccent(value)) change({ accent: value });
  };
  const reset = () => change({ accent: null });
  return <AppearancePanel title="Accent colour" detail="Used for highlighted controls, links, and selections.">
    <div className="appearance-accent">
      <input aria-label={t('Accent colour')} className="appearance-swatch" type="color" value={accent || '#' + '0'.repeat(6)} onChange={changeAccent}/>
      <div><output className="mono">{accent.toUpperCase() || '—'}</output>
        <small>{t(preference.accent ? 'Your accent' : "The design system's own accent")}</small></div>
      <button type="button" disabled={!preference.accent} onClick={reset}>{t('Reset to default accent')}</button>
    </div>
  </AppearancePanel>;
}

function readHighlight() {
  const root = document.documentElement;
  const direct = getComputedStyle(root).getPropertyValue('--highlight').trim();
  if (isAccent(direct)) return direct;
  const probe = document.createElement('span');
  probe.style.color = 'var(--highlight)';
  probe.hidden = true;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return '';
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return '#' + Array.from(context.getImageData(0, 0, 1, 1).data.subarray(0, 3), byte => byte.toString(16).padStart(2, '0')).join('');
}

function Typography({ appearance }: { appearance: Appearance }) {
  const t = useT();
  const { preference, scheme, change } = appearance;
  return <AppearancePanel title="Font" detail="Changes the interface and headings. Fonts inside your artwork stay as they are.">
    <div className="appearance-fonts" role="radiogroup" aria-label={t('Font')}>
      {fontChoices.map(font => <label className="appearance-option" key={font.id}>
        <input type="radio" name="appearance-font" checked={preference.font === font.id} onChange={() => change({ font: font.id })}/>
        <span className={font.family ? 'appearance-specimen' : 'appearance-specimen theme-preview'} aria-hidden="true"
          data-preview-theme={font.family ? undefined : preference.theme} data-preview-scheme={font.family ? undefined : scheme}
          style={font.family ? { fontFamily: uiFont(font.family) } : undefined}>Ag</span>
        <span className="appearance-option-name">{t(font.label)}</span>
      </label>)}
    </div>
  </AppearancePanel>;
}

function ImportGuide({ guide, store, busy, feedback }: {
  guide: React.RefObject<HTMLDetailsElement | null>; store(files: File[]): Promise<void>; busy: boolean; feedback: string;
}) {
  const t = useT();
  const upload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length) void store(files);
  };
  const folderInput = (input: HTMLInputElement | null) => { if (input) input.webkitdirectory = true; };
  return <details ref={guide} className="panel appearance-guide">
    <summary>{t('Make a design system')}</summary>
    <p>{t('Put manifest.json and theme.css in the same folder. List light and dark schemes in the manifest. Optional fonts go in fonts/ as WOFF2 files. Network fonts and other resource URLs are not allowed.')}</p>
    <div className="toolbar">
      <a href="/assets/theme-template.json" download="manifest.json">{t('Download manifest template')}</a>
      <a href="/assets/theme-template.css" download="theme.css">{t('Download CSS template')}</a>
    </div>
    <label>{t('Upload design system folder')}<input type="file" ref={folderInput} disabled={busy} onChange={upload}/></label>
    {feedback && <p role="status">{t(feedback)}</p>}
  </details>;
}
