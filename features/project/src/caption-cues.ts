import { captionCues, captionTextLimit, Refusal, type CaptionCue } from '@sanaa/contracts';
import type { CaptionRange } from './caption-pieces.js';

export type CaptionWords = CaptionRange & { text: string };
const widths = [42, 84, 168, 336, 499];
const encoder = new TextEncoder();

export function captionText(value: string) {
  return value.replaceAll('\0', '').replaceAll('{\\', '{ \\').replace(/\s+/gu, ' ').trim();
}

export function buildCaptionCues(pieces: CaptionWords[], exportable: (cues: CaptionCue[]) => boolean) {
  for (const width of widths) {
    const spans = width === widths[0] ? pieces : joinPieces(pieces, width);
    const cues = fitCues(spans, width);
    if (cues && captionCues.safeParse(cues).success && exportable(cues)) return cues;
  }
  throw captionOverflow();
}

function fitCues(spans: CaptionWords[], width: number) {
  const result: CaptionCue[] = [];
  for (const span of spans) {
    const cues = timedCues(span, width);
    if (!cues) return;
    result.push(...cues);
  }
  return result;
}

export function captionOverflow() {
  return new Refusal('invalid_input', 'The recognized speech exceeds the caption limits. Generate captions for a shorter project.');
}

export function captionBytes(text: string) {
  const bytes = encoder.encode(text).length;
  if (bytes > captionTextLimit) throw captionOverflow();
  return bytes;
}

function joinPieces(pieces: CaptionWords[], width: number) {
  const joined: CaptionWords[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    if (!last || last.text.length + 1 + piece.text.length > width * 2) joined.push({ ...piece });
    else { last.text += ' ' + piece.text; last.endMs = piece.endMs; }
  }
  return joined;
}

function timedCues({ startMs, endMs, text }: CaptionWords, width: number) {
  const lines = wrapLines(text, width);
  const chunks: string[] = [];
  for (let at = 0; at < lines.length; at += 2) chunks.push(lines.slice(at, at + 2).join('\n'));
  const duration = endMs - startMs;
  if (chunks.length > duration) return;
  const total = chunks.reduce((sum, value) => sum + value.length, 0);
  let used = 0;
  let start = startMs;
  return chunks.map((text, index) => {
    used += text.length;
    const end = Math.max(start + 1, Math.min(endMs - (chunks.length - index - 1), startMs + Math.round(duration * used / total)));
    const cue = { startMs: start, endMs: end, text };
    start = end;
    return cue;
  });
}

function wrapLines(text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ').flatMap(value => wordParts(value, width))) {
    const next = line ? line + ' ' + word : word;
    if (next.length <= width) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

function wordParts(word: string, width: number) {
  if (word.length <= width) return [word];
  const parts: string[] = [];
  let part = '';
  for (const char of word) {
    if (part.length + char.length > width) { parts.push(part); part = ''; }
    part += char;
  }
  if (part) parts.push(part);
  return parts;
}
