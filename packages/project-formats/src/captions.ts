import { parseCaptions } from '@jini-ai/file-processor/captions';
import { captionCues, captionTextLimit, orderedCues, Refusal, type CaptionCue, type CaptionKind } from '@sanaa/contracts';

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function invalid() { return new Refusal('invalid_input', 'Use plain SRT or WebVTT cues with valid times. Styles and cue settings are not supported.'); }
function checkSize(text: string) {
  if (new TextEncoder().encode(text).length > captionTextLimit) throw new Refusal('invalid_input', 'The caption file exceeds 48 KiB.');
}

function writeTime(ms: number, kind: CaptionKind) {
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  return parts.map(value => String(value).padStart(2, '0')).join(':') + (kind === 'srt' ? ',' : '.') + String(ms % 1000).padStart(3, '0');
}

export const captions = {
  read(kind: CaptionKind, text: string) {
    checkSize(text);
    try {
      return parseCaptions({ format: kind, text }, { lenientCueMarkup: true, allowWebVttHeaderArrow: true });
    } catch (error) {
      if (error instanceof TypeError || error instanceof RangeError) throw invalid();
      throw error;
    }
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
