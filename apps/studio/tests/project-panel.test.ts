import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project } from '@sanaa/contracts';
import { ProjectPanel } from '../src/pages/ProjectPanel.js';
import { useProjects } from '../src/pages/project-model.js';
import { createApi } from '../src/shared/api.js';
import { ReadProvider, useTools } from '../src/shared/hooks.js';

function renderLinkedProject(kind: 'Video' | 'Audio', state: 'available' | 'missing') {
  const assetId = crypto.randomUUID();
  const node = { name: 'Opening', metadata: {}, markers: [] };
  const range = { start: { value: 15, rate: 30 }, duration: { value: 60, rate: 30 } };
  const reference = { key: 'default', name: '', targetUrl: null, availableRange: null, metadata: {} };
  const active: Project = { id: crypto.randomUUID(), revision: 3, document: {
    ...node, globalStart: null, stack: node, tracks: [{ ...node, kind, items: [
      { ...node, metadata: { sanaa: { assetId } }, kind: 'clip', reference, range },
    ] }],
  } };
  const api = createApi(async () => { throw new Error('offline'); });
  function Panel() {
    const session = useTools(api);
    const model = useProjects(session, () => undefined);
    return createElement(ProjectPanel, {
      session, jobs: [], showJob() {},
      useProject: (): ReturnType<typeof useProjects> => ({ ...model, active, id: active.id, links: [
        { track: 0, item: 0, name: 'Opening', assetId, mediaKind: kind === 'Video' ? 'video' : 'audio', state },
      ] }),
      usePreview: ({ assetId: selected }) => ({
        url: selected === assetId ? '/opening.mp4' : undefined, current: undefined, monitoring: undefined,
        pending: false, queueing: false, generate: async () => {},
      }),
    });
  }
  return renderToStaticMarkup(createElement(ReadProvider, null, createElement(Panel)));
}

test('a linked video shows the preview and its saved revision', () => {
  const html = renderLinkedProject('Video', 'available');
  assert.match(html, /Revision 3/);
  assert.match(html, /Opening · Linked/);
  assert.match(html, /src="\/opening.mp4"/);
});

test('missing media still offers relinking without a broken preview', () => {
  const html = renderLinkedProject('Video', 'missing');
  assert.match(html, /Opening · Missing media/);
  assert.match(html, /Save clip link/);
  assert.doesNotMatch(html, /Preview video|Generate proxy/);
});

test('linked audio offers relinking without video controls', () => {
  const html = renderLinkedProject('Audio', 'available');
  assert.match(html, /Opening · Linked/);
  assert.match(html, /Save clip link/);
  assert.doesNotMatch(html, /Preview video|Generate proxy/);
});
