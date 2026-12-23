export const captionWindowMs = 20;
export type CaptionRange = { startMs: number; endMs: number };
type Span = { start: number; end: number };

const speechLevel = 0.01;
const pause = 160 / captionWindowMs;
const shortest = 400 / captionWindowMs;
const longest = 10_000 / captionWindowMs;

export function captionPieces(levels: ArrayLike<number>, durationMs: number): CaptionRange[] {
  const spans = joinShort(speechSpans(levels));
  return spans.flatMap(span => splitLong(span, levels).map(({ start, end }) => ({
    startMs: start * captionWindowMs, endMs: Math.min(end * captionWindowMs, durationMs),
  }))).filter(range => range.endMs > range.startMs);
}

function speechSpans(levels: ArrayLike<number>) {
  const spans: Span[] = [];
  for (let index = 0; index < levels.length; index++) {
    if (levels[index]! < speechLevel) continue;
    const last = spans.at(-1);
    if (last && index - last.end < pause) last.end = index + 1;
    else spans.push({ start: index, end: index + 1 });
  }
  return spans;
}

/** The quiet between two neighbours, or Infinity when they cannot be one piece. */
function joinGap(left?: Span, right?: Span) {
  return left && right && right.end - left.start <= longest ? right.start - left.end : Infinity;
}

function joinShort(spans: Span[]) {
  const joined: Span[] = [];
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index]!;
    const left = joined.at(-1);
    const right = spans[index + 1];
    const toLeft = joinGap(left, span), toRight = joinGap(span, right);
    if (span.end - span.start >= shortest || Math.min(toLeft, toRight) === Infinity) joined.push(span);
    else if (left && toLeft <= toRight) left.end = span.end;
    else if (right) right.start = span.start;
  }
  return joined;
}

function splitLong({ start, end }: Span, levels: ArrayLike<number>) {
  const spans: Span[] = [];
  while (end - start > longest) {
    // Leave room for the next piece and choose the latest boundary when levels tie.
    const latest = Math.min(start + longest, end - shortest);
    let split = latest;
    for (let at = latest - 1; at >= start + shortest; at--) {
      if (levels[at]! < levels[split]!) split = at;
    }
    spans.push({ start, end: split });
    start = split;
  }
  spans.push({ start, end });
  return spans.filter(span => hasSpeech(levels, span));
}

function hasSpeech(levels: ArrayLike<number>, { start, end }: Span) {
  for (let index = start; index < end; index++) if (levels[index]! >= speechLevel) return true;
  return false;
}
