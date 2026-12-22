import { parseCaptions, writeCaptions } from '@jini-ai/file-processor/captions';
import { captionCues, captionTextLimit, Refusal, type CaptionCue, type CaptionKind } from '@sanaa/contracts';

function invalid() { return new Refusal('invalid_input', 'Use plain SRT or WebVTT cues with valid times. Styles and cue settings are not supported.'); }
function tooLarge() { return new Refusal('invalid_input', 'The caption file exceeds 48 KiB.'); }
function checkSize(text: string) {
  if (new TextEncoder().encode(text).length > captionTextLimit) throw tooLarge();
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
    try {
      return writeCaptions({ format: kind, cues: parsed.data });
    } catch (error) {
      if (error instanceof RangeError) throw tooLarge();
      if (error instanceof TypeError) throw invalid();
      throw error;
    }
  },
};
