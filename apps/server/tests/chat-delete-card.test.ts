import assert from 'node:assert/strict';
import test from 'node:test';
import { chatCall, nativeTurn, spoken, subprocessFixture } from './fixtures/chat-host.js';
import { chatStream } from './fixtures/external-driver.js';

// The scripted CLIs ask before their delete the way the real ones do: Claude through its permission hook, Codex through
// its app server's approval request. Both run the settings a new owner has.
const card = /"name":"studio_approval","id":"([^"]+)","input":(\{.*\})\}\n/;

for (const cli of ['claude', 'codex'] as const) {
  test('a default ' + cli + ' chat starts, with no card', { timeout: 40_000 }, async context => {
    const app = await subprocessFixture(cli);
    context.after(() => app.close());
    const reply = await nativeTurn(app, cli);
    assert.match(reply, /event: end\ndata: \{"status":"succeeded"\}/);
    assert.match(spoken(reply), /Started fixture at \/library/);
    assert.doesNotMatch(reply, /studio_approval/);
  });

  for (const approve of [true, false]) {
    test('a ' + cli + ' delete waits on a card for the owner, who ' + (approve ? 'approves' : 'declines'), { timeout: 40_000 }, async context => {
      const app = await subprocessFixture(cli);
      context.after(() => app.close());
      const chat = chatStream(await app.post('/api/chat', { provider: cli, message: 'Run the fixture delete.' }, AbortSignal.timeout(30_000)));
      const [, id, input] = await chat.until(card);
      // Jini resolves what the command would delete and lists the paths.
      assert.match(input!, /studio-mcp-thread\/fixture-folder"/);
      assert.match(input!, /"label":"Delete from this computer\?"/);
      // Give an unheld delete the time to report itself: nothing may, until the owner answers.
      let answered = false;
      const outcome = chat.until(/Fixture (deleted|kept)/).then(() => { answered = true; });
      await new Promise(resolve => setTimeout(resolve, 750));
      assert.equal(answered, false, 'The CLI is still waiting.');
      await chatCall(app, 'chat.approval.respond', { id, approve });
      await outcome;
      const wire = await chat.ended;
      assert.equal(spoken(wire), approve ? 'Fixture deleted the folder.' : 'Fixture kept the folder.');
      assert.match(wire, /event: end\ndata: \{"status":"succeeded"\}/);
    });
  }
}

for (const example of [
  { name: 'paid media', request: 'media request', details: /A test clip/, declined: 'Fixture skipped generation.' },
  { name: 'public posting', request: 'publication', details: /A test announcement/, declined: 'Fixture kept the draft.' },
]) {
  test(example.name + ' from a personal tool waits for the owner', { timeout: 40_000 }, async context => {
    const app = await subprocessFixture('claude');
    context.after(() => app.close());
    const message = 'Run the fixture ' + example.request + '.';
    const chat = chatStream(await app.post('/api/chat', { provider: 'claude', message }, AbortSignal.timeout(30_000)));
    const [, id, input] = await chat.until(card);
    assert.match(input!, /"tool":"cli\.personal_tool"/);
    assert.match(input!, example.details);
    await chatCall(app, 'chat.approval.respond', { id, approve: false });
    const wire = await chat.ended;
    assert.equal(spoken(wire), example.declined);
    assert.match(wire, /event: end\ndata: \{"status":"succeeded"\}/);
  });
}
