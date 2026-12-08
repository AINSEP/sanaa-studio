import { rmSync } from 'node:fs';
import { run, probeMedia } from './media.mjs';

const rate = 16_000;
const voice = 'Samantha';
const pauseMs = 1750;
export const lines = [
  'The blue lantern guides us home.',
  'A small boat crosses the harbor.',
  'Morning light moves over the water.',
  'The silver compass points north.',
];
const short = 'The blue lantern guides us home. The silver compass points north.';

function source(media, sentence) {
  const scratch = media.output('utterance.aiff');
  try {
    run('/usr/bin/say', ['-v', voice, '-r', '145', '-o', scratch, sentence]);
    const data = media.encode(['-i', scratch, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-codec:a', 'pcm_s16le', '-']);
    return trimEdges(data);
  } finally {
    rmSync(scratch, { force: true });
  }
}

function trimEdges(pcm) {
  let first = 0, last = pcm.length - 2;
  while (first < pcm.length && Math.abs(pcm.readInt16LE(first)) < 200) first += 2;
  while (last > first && Math.abs(pcm.readInt16LE(last)) < 200) last -= 2;
  if (first >= pcm.length) throw new Error('The installed say voice returned no speech.');
  const padding = rate * 2 * .065;
  return pcm.subarray(Math.max(0, first - padding), Math.min(pcm.length, last + 2 + padding));
}

function wav(media, name, pcm) {
  media.encode(['-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', '-', '-map_metadata', '-1',
    '-flags:a', '+bitexact', '-c:a', 'pcm_s16le', media.output(name)], pcm);
}

export function makeSpeech(media, ffprobe) {
  const spoken = lines.map(sentence => source(media, sentence));
  const ranges = [];
  const gap = Buffer.alloc(pauseMs * rate * 2 / 1000);
  let elapsed = 0;
  const track = spoken.flatMap((pcm, index) => {
    elapsed += pcm.length / 2 / rate * 1000;
    if (index === spoken.length - 1) return [pcm];
    ranges.push({ startMs: Math.round(elapsed), endMs: Math.round(elapsed += pauseMs) });
    return [pcm, gap];
  });
  wav(media, 'dock-mic.wav', source(media, short));
  wav(media, 'speech.wav', Buffer.concat(track));
  const mic = probeMedia(ffprobe, media.output('dock-mic.wav')).durationMs;
  const full = probeMedia(ffprobe, media.output('speech.wav')).durationMs;
  if (mic >= 12000 || !mic || full < 10000 || full > 30000) throw new Error('say audio durations do not fit the fixtures.');
  return { mic, full, ranges, short: short.split(/(?<=\.) /) };
}
