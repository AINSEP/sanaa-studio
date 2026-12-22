const limit = 1500;
const trim = text => text.length > limit ? text.slice(0, limit) + ' … [' + (text.length - limit) + ' more characters]' : text;
const quoted = text => '```\n' + text.replaceAll('```', "'''") + '\n```';

function resultText(content) {
  if (content === undefined) return '(no result before the turn ended)';
  if (!Array.isArray(content.content)) return JSON.stringify(content);
  return content.content.map(block => block.type === 'image'
    ? '[image ' + block.mimeType + ', ' + Buffer.byteLength(block.data, 'base64') + ' bytes]' : block.text ?? JSON.stringify(block)).join('\n');
}

function callText({ name, input, result, isError }) {
  return ['### Tool call: ' + name, quoted(JSON.stringify(input)), isError ? 'Result (FAILED):' : 'Result:', quoted(trim(resultText(result)))].join('\n\n');
}

function turnText({ number, status, message, calls, approvals, reply, errors }) {
  return [
    '## Turn ' + number + ' (' + status + ')',
    '**User:** ' + message,
    ...calls.map(callText),
    ...approvals.map(({ tool, approved }) => '_Approval card for ' + tool + ': ' + (approved ? 'approved' : 'declined') + ' by the owner._'),
    '**Final reply:** ' + (reply ?? '(none)'),
    ...errors.map(error => '**Turn error:** ' + error.message),
  ].join('\n\n');
}

export function transcript({ id, turns }) {
  return ['# Transcript: ' + id, ...turns.filter(turn => turn.status !== 'not_run').map(turnText), ''].join('\n\n');
}
