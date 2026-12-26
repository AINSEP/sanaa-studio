import { useEffect, useState } from 'react';
import type { CraftEditorPage, EditorPanelPlace } from '@sanaa/contracts';
import { fitZoom } from './layout.js';
import { frameReports } from './reports.js';

/** The zoom each frame draws at now, for a page that asks to be fitted. The shell lines up with the same value. */
const zooms = frameReports<number>();

const zoomed = (site: CraftEditorPage, zoom: number | undefined) => zoom === undefined ? site : { ...site, zoom };

/** The page as its frame draws it now. */
export function useDrawnPage(site: CraftEditorPage | undefined) {
  const zoom = zooms.useReport(site?.moduleId);
  return site && zoomed(site, zoom);
}

/** Fit the frame into `row` as the window changes. It only restyles the frame, so the open document stays. */
export function useFittedPage(site: CraftEditorPage, row: HTMLElement | null, place: EditorPanelPlace | undefined) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!site.fit || !row) return;
    const observer = new ResizeObserver(() => setWidth(row.clientWidth));
    observer.observe(row);
    return () => observer.disconnect();
  }, [site.fit, row]);
  const zoom = width ? fitZoom(site, width, place) : undefined;
  useEffect(() => zoom === undefined ? undefined : zooms.publish(site.moduleId, zoom), [site.moduleId, zoom]);
  return zoomed(site, zoom);
}
