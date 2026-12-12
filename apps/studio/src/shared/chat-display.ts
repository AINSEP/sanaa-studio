import { useState } from 'react';
import { z } from 'zod';
import { readDockPreference, saveDockPreference } from './preferences.js';
import type { useT } from '@jini-ai/ui';

const display = z.object({
  toolCallDisplay: z.enum(['show', 'collapsed', 'hidden']),
  showUsageLine: z.boolean(),
  showThinking: z.boolean(),
});
const defaults: z.infer<typeof display> = { toolCallDisplay: 'collapsed', showUsageLine: false, showThinking: false };

export function parseDisplay(raw: string) {
  try { return display.safeParse(JSON.parse(raw)).data ?? defaults; }
  catch { return defaults; }
}

export function useChatDisplay(t: ReturnType<typeof useT>) {
  const [props, setProps] = useState(() => parseDisplay(readDockPreference('display', 'null')));
  const update = (change: Partial<typeof props>) => {
    const next = { ...props, ...change };
    setProps(next);
    saveDockPreference('display', JSON.stringify(next));
  };
  const tools = (key: typeof props.toolCallDisplay, label: string) => ({
    key, label, role: 'menuitemradio', checked: props.toolCallDisplay === key, onSelect: () => update({ toolCallDisplay: key }),
  });
  const toggle = (key: 'showUsageLine' | 'showThinking', label: string) => ({
    key, label, checked: props[key], onSelect: () => update({ [key]: !props[key] }),
  });
  return { props, sections: [
    { key: 'tools', label: t('Tool calls'), items: [
      tools('show', t('Show')), tools('collapsed', t('Collapse')), tools('hidden', t('Hide')),
    ] },
    { key: 'details', label: t('Reply details'), items: [
      toggle('showThinking', t('Show thinking when available')), toggle('showUsageLine', t('Show usage when available')),
    ] },
  ] };
}
