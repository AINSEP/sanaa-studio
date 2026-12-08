import { captionCues, captionTextLimit, orderedCues, Refusal, type CaptionCue, type CaptionKind } from '@sanaa/contracts';

const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': '\u00a0', '&lrm;': '\u200e', '&rlm;': '\u200f' };
const plain = (text: string) => text.replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, match => entities[match]!);
const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function invalid() { return new Refusal('invalid_input', 'Use plain SRT or WebVTT cues with valid times. Styles and cue settings are not supported.'); }
function checkSize(text: string) {
  if (new TextEncoder().encode(text).length > captionTextLimit) throw new Refusal('invalid_input', 'The caption file exceeds 48 KiB.');
}

function readTime(value: string, kind: CaptionKind) {
  const pattern = kind === 'srt' ? /^(\d{2,3}):([0-5]\d):([0-5]\d),(\d{3})$/ :
    /^(?:(\d{2,3}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
  const match = pattern.exec(value);
  if (!match) throw invalid();
  return Number(match[1] ?? 0) * 3600000 + Number(match[2]) * 60000 + Number(match[3]) * 1000 + Number(match[4]);
}

function withoutCueId(lines: string[], kind: CaptionKind) {
  const first = lines[0] ?? '';
  if (first.includes('-->')) return lines;
  if (kind === 'srt' && !/^\d+$/.test(first)) throw invalid();
  if (kind === 'vtt' && /^(STYLE|REGION)(?:\s|$)/.test(first)) throw invalid();
  return lines.slice(1);
}

function readBlock(block: string, kind: CaptionKind): CaptionCue {
  const [timing = '', ...body] = withoutCueId(block.split('\n'), kind);
  const ends = timing.trim().split(/[ \t]+-->[ \t]+/);
  const text = body.join('\n');
  if (ends.length !== 2 || /<[^>]+>|{\\/.test(text)) throw invalid();
  return { startMs: readTime(ends[0]!, kind), endMs: readTime(ends[1]!, kind), text: plain(text) };
}

function writeTime(ms: number, kind: CaptionKind) {
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  return parts.map(value => String(value).padStart(2, '0')).join(':') + (kind === 'srt' ? ',' : '.') + String(ms % 1000).padStart(3, '0');
}

export const captions = {
  read(kind: CaptionKind, text: string) {
    checkSize(text);
    const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    let blocks = source ? source.split(/\n(?:[ \t]*\n)+/) : [];
    if (kind === 'vtt') {
      if (!/^WEBVTT(?:[ \t][^\n]*)?$/.test(blocks.shift() ?? '')) throw invalid();
      blocks = blocks.filter(block => !/^NOTE(?:[ \t]|\n|$)/.test(block));
    }
    const parsed = captionCues.safeParse(blocks.map(block => readBlock(block, kind)));
    if (!parsed.success) throw invalid();
    return orderedCues(parsed.data);
  },
  write(kind: CaptionKind, cues: CaptionCue[]) {
    const parsed = captionCues.safeParse(cues);
    if (!parsed.success) throw invalid();
    const blocks = orderedCues(parsed.data).map(({ startMs, endMs, text }, index) => {
      const timing = writeTime(startMs, kind) + ' --> ' + writeTime(endMs, kind);
      return (kind === 'srt' ? index + 1 + '\n' : '') + timing + '\n' + escaped(text);
    });
    const result = (kind === 'vtt' ? 'WEBVTT\n\n' : '') + blocks.join('\n\n') + (blocks.length ? '\n' : '');
    checkSize(result);
    return result;
  },
};
