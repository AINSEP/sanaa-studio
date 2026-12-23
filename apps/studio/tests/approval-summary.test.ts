import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApprovalSummary } from '../src/shared/chat-approval.js';

type Entry = Parameters<typeof ApprovalSummary>[0]['entry'];
const render = (entry: Entry) => renderToStaticMarkup(createElement(ApprovalSummary, { entry, t: (key: string) => key }));
const entry = (name: string, complete = true): Entry => ({ tool: 'project.delete', input: { id: 'project-1' },
  subject: { sentence: 'Delete the video project {project}?', values: { project: name }, complete } });

test('a name is boxed off, and the exact request starts closed only when the sentence covers it', () => {
  const html = render(entry('Beach trip'));
  assert.ok(html.includes('Delete the video project <bdi class="approval-name">Beach trip</bdi>?'), html);
  assert.ok(html.includes('<details class="approval-input">') && html.includes('project-1'), html);
  assert.ok(render(entry('Beach trip', false)).includes('<details class="approval-input" open="">'));
});

test('a hostile name stays text, whole, and cannot turn the reading direction', () => {
  const html = render(entry('"? <img src=x> {project} \u202e' + 'a'.repeat(500)));
  assert.ok(html.includes('&quot;? &lt;img src=x&gt; {project} \\u202e' + 'a'.repeat(500) + '</bdi>?'), html);
  assert.ok(!html.includes('<img') && !html.includes('\u202e'));
});

test('every embedding and isolate control is written out, so a name cannot end its own box', () => {
  const html = render(entry('end\u2069 then \u202a\u202b\u202c \u2066\u2067\u2068'));
  assert.ok(html.includes('end\\u2069 then \\u202a\\u202b\\u202c \\u2066\\u2067\\u2068</bdi>?'), html);
  assert.ok(!/[\u202a-\u202e\u2066-\u2069]/.test(html));
});

test('lists, numbers and blank names each read as what they are', () => {
  const html = render({ tool: 'layers.delete', input: {},
    subject: { sentence: 'Delete {count}: {layers}?', values: { count: 2, layers: ['Title', ' '] }, complete: true } });
  assert.ok(html.includes('Delete 2: <bdi class="approval-name">Title</bdi>, <em>No name</em>?'), html);
});

test('a card with no sentence keeps the tool title and shows the input', () => {
  const html = render({ tool: 'test.trash', input: { note: 'left \u202d right' } });
  assert.ok(html.includes('<p class="approval-sentence">test.trash</p>'), html);
  assert.ok(html.includes('<details class="approval-input" open="">') && html.includes('left \\u202d right'), html);
});
