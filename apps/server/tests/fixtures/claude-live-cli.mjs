// Scripted stream-json fixture for a live chat: it answers every turn until Studio closes it.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const session = 'a13b9415-dcb9-4d76-a87b-6e318e9cde73';
const model = 'claude-sonnet-5-5';
const emit = frame => { process.stdout.write(JSON.stringify(frame) + '\n'); };

for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line);
  if (frame.type === 'control_request') {
    const models = [{ value: 'sonnet', resolvedModel: model, displayName: 'Sonnet' }];
    emit({ type: 'control_response', response: { subtype: 'success', request_id: frame.request_id, response: { models } } });
    continue;
  }
  if (frame.type !== 'user') continue;
  appendFileSync(new URL('./calls.jsonl', import.meta.url), JSON.stringify({ args, cwd: process.cwd(), prompt: JSON.stringify(frame.message.content), pid: process.pid }) + '\n');
  // Replaying the owner's message is how the real CLI acknowledges it.
  emit({ type: 'user', uuid: frame.uuid, message: frame.message, session_id: session });
  emit({ type: 'system', subtype: 'init', session_id: session, model, mcp_servers: [{ name: 'jini', status: 'connected' }] });
  emit({ type: 'assistant', message: { id: 'msg-' + Date.now(), model, content: [{ type: 'text', text: 'Live fixture reply' }] } });
  emit({ type: 'result', subtype: 'success', session_id: session, stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 7 } });
}
