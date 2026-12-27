import type { ChatEvent, ChatMessage } from '@sanaa/contracts';
import { agentEvent } from './approval-events.js';

export const HISTORY_ROWS = 240;
const HISTORY_CHARS = 120_000;
const LINE_CHARS = 1500;
/** A split chat's first row carries the earlier chat, so it gets more room than a reply and leaves some for new turns. */
const SEED_CHARS = 8000;
const SEED_HEAD_CHARS = 200;
const TOOL_INPUT_CHARS = 120;
const TOOL_RESULT_CHARS = 200;
const OMITTED = '…[earlier context omitted]';

const PARTIAL = '[partial tool interaction]';

type ToolLine = { id: string; kind: 'tool_use' | 'tool_result'; text: string; clipped: boolean };
type Projection = ReturnType<typeof projectRow>;

export function promptHistory(messages: ChatMessage[], current: string): string {
  const kept = messages.filter(row => row.id !== current && row.agentId !== 'local');
  const rows = kept.slice(-HISTORY_ROWS);
  const projected = rows.map(projectRow).filter(line => line.text);
  const budget = HISTORY_CHARS - OMITTED.length - 1;
  const fitted = fitLines(projected, budget);
  const clipped = kept.length > rows.length || projected.some(line => line.clipped) || fitted.clipped;
  return clipped ? OMITTED + '\n' + fitted.text : fitted.text;
}

function projectRow(row: ChatMessage) {
  const prefix = row.role + ': ';
  const content = rowContent(row);
  const status = row.runStatus && row.runStatus !== 'succeeded'
    ? '[run ' + (row.runStatus === 'canceled' ? 'stopped' : row.runStatus) + ']' : '';
  const tools = (row.events ?? []).map(projectEvent).filter(line => line !== undefined);
  const groups = groupTools(tools);
  const files = row.attachments?.map(file => file.name).join(', ');
  const summary = [content.text, files && '[attached ' + files + ']', status].filter(Boolean).join(' ');
  const parts = [summary, ...tools.map(line => annotatedLine(line, groups))].filter(Boolean);
  return { prefix, summary, groups, text: parts.length ? prefix + parts.join(' ') : '',
    clipped: content.clipped || tools.some(line => line.clipped) };
}

/** A split chat's seed keeps its opening note and its newest end. Jini gives it this id shape and does not export its own test for it. */
function rowContent(row: ChatMessage) {
  if (row.role !== 'assistant' || !row.id.startsWith('fork-')) return clip(row.content.trim() ? row.content : '', LINE_CHARS);
  if (row.content.length <= SEED_CHARS) return { text: row.content, clipped: false };
  const head = row.content.slice(0, SEED_HEAD_CHARS).replace(/[\ud800-\udbff]$/, '');
  const tail = row.content.slice(SEED_HEAD_CHARS - SEED_CHARS).replace(/^[\udc00-\udfff]/, '');
  return { text: head + '…' + tail, clipped: true };
}

function projectEvent(event: ChatEvent): ToolLine | undefined {
  if (event.kind === 'tool_use') {
    const input = clip(JSON.stringify(agentEvent(event).input), TOOL_INPUT_CHARS);
    return { id: event.id, kind: event.kind, text: 'tool_use ' + event.name + ' [' + event.id + '] ' + input.text, clipped: input.clipped };
  }
  if (event.kind === 'tool_result') {
    const content = clip(event.content, TOOL_RESULT_CHARS);
    return { id: event.toolUseId, kind: event.kind,
      text: 'tool_result [' + event.toolUseId + '] ' + (event.isError ? 'failed' : 'ok') + ' ' + content.text, clipped: content.clipped };
  }
  return undefined;
}

function clip(text: string, limit: number) {
  if (text.length <= limit) return { text, clipped: false };
  const last = text.charCodeAt(limit - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit;
  return { text: text.slice(0, end) + '…', clipped: true };
}

function groupTools(lines: ToolLine[]) {
  const groups = new Map<string, ToolLine[]>();
  for (const line of lines) {
    const group = groups.get(line.id) ?? [];
    group.push(line);
    // Rank a group by its latest event, including when calls and results are interleaved.
    groups.delete(line.id);
    groups.set(line.id, group);
  }
  return groups;
}

function complete(lines: ToolLine[]) {
  return lines.some(line => line.kind === 'tool_use') && lines.some(line => line.kind === 'tool_result');
}

function annotatedLine(line: ToolLine, groups: Map<string, ToolLine[]>) {
  const group = groups.get(line.id);
  return group && complete(group) ? line.text : line.text + ' ' + PARTIAL;
}

function fitOversized({ prefix, summary, groups }: Projection, budget: number) {
  const recent = [...groups.values()].reverse();
  const prioritized = [...recent.filter(complete), ...recent.filter(group => !complete(group))];
  const kept = new Set<ToolLine[]>();
  let remaining = budget - prefix.length;
  for (const group of prioritized) {
    const size = groupText(group).length + 1;
    if (size > remaining) continue;
    kept.add(group);
    remaining -= size;
  }
  if (!kept.size) {
    const latest = prioritized[0]?.at(-1);
    if (!latest) return prefix + clip(summary, remaining - 1).text;
    const limit = remaining - PARTIAL.length - 2;
    return prefix + clip(latest.text, limit).text + ' ' + PARTIAL;
  }
  const parts = [...groups.values()].filter(group => kept.has(group)).map(groupText);
  if (summary && summary.length <= remaining) parts.unshift(summary);
  return prefix + parts.join(' ');
}

function groupText(group: ToolLine[]) {
  const text = group.map(line => line.text).join(' ');
  return complete(group) ? text : text + ' ' + PARTIAL;
}

function fitLines(lines: Projection[], budget: number) {
  const kept: string[] = [];
  let size = 0;
  for (const row of [...lines].reverse()) {
    const next = size + (kept.length ? 1 : 0) + row.text.length;
    if (next > budget) {
      const text = kept.length ? kept.reverse().join('\n') : fitOversized(row, budget);
      return { text, clipped: true };
    }
    kept.push(row.text);
    size = next;
  }
  return { text: kept.reverse().join('\n'), clipped: false };
}
