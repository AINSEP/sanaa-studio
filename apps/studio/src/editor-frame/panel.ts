import { useState } from 'react';
import type { CraftEditorPage } from '@sanaa/contracts';

export type EditorTab = 'controls' | 'ai';
export type EditorPanel = {
  /** The editor on the current page, if that page is one. */
  site: CraftEditorPage | undefined;
  tab: EditorTab;
  setTab(tab: EditorTab): void;
  /** Whether the AI tab is showing, so the chat takes the editor page's panel column. */
  assistant: boolean;
  /** The chat's column on the editor page, when it is showing. */
  column: CraftEditorPage['panel'] | undefined;
};

/** Which side of the right-hand column an editor page shows. */
export function useEditorPanel(site: CraftEditorPage | undefined): EditorPanel {
  const [tab, setTab] = useState<EditorTab>('controls');
  const assistant = site !== undefined && tab === 'ai';
  return { site, tab, setTab, assistant, column: assistant ? site.panel : undefined };
}
