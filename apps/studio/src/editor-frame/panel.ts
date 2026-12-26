import type { CraftEditorPage } from '@sanaa/contracts';
import { chatColumn } from './layout.js';
import { useEditorPlace } from './place.js';
import type { LibraryMenu } from '../shell/menus.js';
import { useLibraryMenu } from './library.js';
import { useDrawnPage } from './zoom.js';

/** What the shell needs to know about the editor on the current page. */
export type EditorPanel = {
  /** The editor on the current page, if that page is one. */
  site: CraftEditorPage | undefined;
  /** Its Open from Library and Save to Library, once its files are installed. */
  library: LibraryMenu | undefined;
  /** Where the chat lies in the right column: `top` from the top of the window, `bottom` from its foot. */
  column: ReturnType<typeof chatColumn> | undefined;
};

export function useEditorPanel(site: CraftEditorPage | undefined): EditorPanel {
  const library = useLibraryMenu(site?.moduleId);
  const place = useEditorPlace(site?.moduleId);
  const drawn = useDrawnPage(site);
  return { site: drawn, library, column: drawn && chatColumn(drawn, place) };
}
