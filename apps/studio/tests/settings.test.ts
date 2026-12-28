import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { settingsDefaults, type MemorySnapshot } from '@sanaa/contracts';
import { dictionaries } from '../src/i18n.js';
import { SettingsPage } from '../src/pages/SettingsPage.js';
import { createApi } from '../src/shared/api.js';
import { MemoryReadings } from '../src/shared/diagnostics.js';
import { ResourcesProvider } from '../src/shared/resources-state.js';

Object.assign(globalThis, { window: globalThis.window ?? { HTMLIFrameElement: class {} } });
const render = (children: ReactNode) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children }));
const api = createApi(async () => assert.fail('Rendering must not fetch'));
const session = { api, invoke: async () => assert.fail('Rendering must not run a tool') };
const appearance = { preference: { theme: 'ember', scheme: 'system', accent: null, font: 'theme' }, scheme: 'dark' };
const diagnostics = { t: (key: string) => key, approvals: [], activityRead: {},
  activity: [{ id: 'a', occurred: 1, tool: 'brand.create', state: 'completed', caller: 'agent' }] };

function settings(tab?: string) {
  let privacyReads = 0;
  const props = {
    tab, session, diagnostics, appearance, inventory: { providers: [], selection: { agentId: 'local' }, checking: false, failed: false },
    access: { localAccess: 'open', canManage: true },
    usePrivacySettingsHook: () => {
      privacyReads++;
      return { settings: { ...settingsDefaults, stripMetadata: false, localAccess: 'open' }, saving: false, failed: false, save: async () => undefined };
    },
  };
  const page = createElement(SettingsPage, props as unknown as Parameters<typeof SettingsPage>[0]);
  const html = render(createElement(ResourcesProvider, { api, children: page }));
  return { html, privacyReads };
}

const content: Record<string, RegExp> = {
  runtimes: /CLI providers.*Use personal settings/s,
  access: /<h2>Local access open<\/h2>.*Lock local access/s,
  privacy: /Remove location data from edited photos/,
  storage: /Reading the media cache…/,
  appearance: /Design system.*Color mode/s,
  activity: /All activity.*<table>.*Assistant/s,
  memory: /Studio processes.*Workspace processes.*Memory unavailable/s,
};

test('every section is one tab of one page titled Settings, and only the open one reads', () => {
  for (const [tab, expected] of Object.entries(content)) {
    const { html, privacyReads } = settings(tab);
    assert.match(html, /<h1>Settings<\/h1>/, tab);
    assert.equal(html.match(/<h1/g)?.length, 1, tab);
    assert.match(html, expected, tab);
    assert.match(html, /role="tablist" aria-label="Settings sections" aria-orientation="vertical"/, tab);
    assert.match(html, new RegExp('<option value="' + tab + '" selected="">'), tab);
    // Appearance holds a saved setting too: whether open editors reload to match the theme.
    assert.equal(privacyReads, ['runtimes', 'privacy', 'appearance'].includes(tab) ? 1 : 0, tab);
    for (const [other, unwanted] of Object.entries(content)) if (other !== tab) assert.doesNotMatch(html, unwanted, tab + ' also draws ' + other);
  }
  for (const tab of [undefined, 'nonsense']) assert.match(settings(tab).html, content.runtimes!);
  assert.doesNotMatch(settings().html, /Open Appearance/);
});

const reading: MemorySnapshot = {
  metric: 'rss-approx', pollIntervalMs: 5000,
  total: { bytes: 2_000_000_000, cpuPercent: 80, highMemory: true, highCpu: true },
  rows: [{ name: 'ffmpeg', role: 'Video tools', group: 'app', pid: 123, ppid: 1, rssBytes: 2_000_000_000, cpuSeconds: 3,
    bytes: 2_000_000_000, cpuPercent: 80, highMemory: true, highCpu: true, metric: 'rss-approx' }],
};

test('the Memory tab shows the totals, their warnings, the processes and what the numbers mean', () => {
  const html = render(createElement(MemoryReadings, { memory: reading, group: 'app' }));
  assert.match(html, /Reported memory.*~2\.0 GB.*Reported CPU.*80%/s);
  assert.match(html, /role="status">Sanaa Studio<span[^>]*>High memory use<\/span><span[^>]*>Sustained high CPU use/);
  assert.match(html, /<table>.*ffmpeg.*123.*High memory use.*Sustained high CPU use/s);
  assert.match(html, /CPU uses one core as 100%\./);
  assert.match(render(createElement(MemoryReadings, { memory: reading, group: 'workspace' })), /No processes in this group/);
});
