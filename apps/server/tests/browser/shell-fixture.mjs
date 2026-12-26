const updatedAt = Date.UTC(2026, 0, 12, 12);
const saved = { id: '10000000-0000-4000-8000-000000000001', title: 'Review the sample workspace', updatedAt, messageCount: 2 };
const empty = { ...saved, id: '10000000-0000-4000-8000-000000000002', title: null, messageCount: 0 };
const answer = 'The sample workspace has one folder for drafts.';
const transcript = [
  { id: 'sample-question', role: 'user', content: 'What is in the sample workspace?', createdAt: updatedAt },
  { id: 'sample-answer', role: 'assistant', content: answer, createdAt: updatedAt, runStatus: 'succeeded', events: [
    { kind: 'tool_use', id: 'sample-tool', name: 'folder.list', input: {} },
    { kind: 'tool_result', toolUseId: 'sample-tool', content: '{"folders":["Drafts"]}', isError: false },
    { kind: 'text', text: answer },
    { kind: 'usage', costUsd: 0, durationMs: 800 },
  ] },
];
const runtime = { id: 'local', name: 'Local tool console', available: true, authStatus: 'ok' };
const replies = {
  'chat.providers': [],
  'chat.conversation.list': [empty, saved],
  'chat.history': transcript,
  'chat.conversation.settings.get': { provider: 'local' },
};

async function reply(route) {
  const { id, input } = route.request().postDataJSON();
  if (!Object.hasOwn(replies, id)) return route.fallback();
  const value = id === 'chat.history' && input.conversationId === empty.id ? [] : replies[id];
  return route.fulfill({ json: { ok: true, value } });
}

/** Keep host runtimes and conversation metadata out of captures. No chat is sent. */
export async function shellFixture(page, scheme, theme) {
  await page.clock.setFixedTime(updatedAt + 20_000);
  await page.addInitScript(value => {
    localStorage.setItem('sanaa.appearance', JSON.stringify(value));
  }, { scheme, theme });
  await page.route('**/api/agents', route => route.fulfill({ json: { agents: [runtime] } }));
  await page.route('**/api/tools/call', reply);
}

export const sampleTitle = saved.title;
export const sampleAnswer = answer;
