import { useEffect } from 'react';
import { useUiFailureReporter } from '@jini-ai/ui';
import type { CraftEditorPage } from '@sanaa/contracts';
import { watchEditorCrashes } from './watch.js';

/** Sends an editor's crashes to the local trace, through the page's own reporter. */
export function useEditorCrashes(frame: HTMLIFrameElement | null, { moduleId, version }: CraftEditorPage) {
  const reporter = useUiFailureReporter();
  useEffect(() => {
    if (!frame || !reporter) return;
    return watchEditorCrashes(frame, { moduleId, version, reporter });
  }, [frame, reporter, moduleId, version]);
}
