/** MPEG audio (MP3) and ADTS AAC frame headers. */
type FrameType = 'audio/mpeg' | 'audio/aac';

export function frameAtStart(bytes: Buffer): FrameType | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff) return;
  const second = bytes.readUInt8(1);
  const third = bytes.readUInt8(2);
  if ((second & 0xf6) === 0xf0 && ((third >> 2) & 15) < 13) return 'audio/aac';
  if (isMpegFrame(second, third)) return 'audio/mpeg';
}

function isMpegFrame(second: number, third: number) {
  const bitrate = third >> 4;
  return (second & 0xe0) === 0xe0 && (second & 0x18) !== 0x08 && (second & 6) !== 0
    && bitrate > 0 && bitrate < 15 && (third & 12) !== 12;
}

/** A frame anywhere in the bytes that another of its kind follows where its stated length says: not a chance match. */
export function followedFrame(bytes: Buffer) {
  for (const { type, frame, length } of headers(bytes)) {
    const next = frame.subarray(length);
    // The version, layer or profile, and sample rate stay the same from one frame to the next.
    if (frameAtStart(next) === type && next[1] === frame[1] && (next.readUInt8(2) & 12) === (frame.readUInt8(2) & 12)) return type;
  }
}

/** A frame that runs to the end of the bytes or past it, so nothing can follow it. */
export function lastFrame(bytes: Buffer) {
  for (const { type, frame, length } of headers(bytes)) if (length >= frame.length) return type;
}

function* headers(bytes: Buffer) {
  for (let at = bytes.indexOf(0xff); at >= 0; at = bytes.indexOf(0xff, at + 1)) {
    const frame = bytes.subarray(at);
    const type = frameAtStart(frame);
    if (type) yield { type, frame, length: type === 'audio/aac' ? aacLength(frame) : mpegLength(frame) };
  }
}

/** ADTS states its length. A cut-off or impossible one can have no follower. */
function aacLength(frame: Buffer) {
  if (frame.length < 6) return frame.length;
  const length = ((frame.readUInt8(3) & 3) << 11) | (frame.readUInt8(4) << 3) | (frame.readUInt8(5) >> 5);
  return length < 7 ? frame.length : length;
}

// Kilobits per second by bitrate index, for MPEG-1 layers I to III, then MPEG-2 and 2.5 layer I, and layers II and III.
const kilobits = [
  [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
];

/** MPEG audio states its bitrate and sample rate, which give the length. */
function mpegLength(frame: Buffer) {
  const second = frame.readUInt8(1);
  const third = frame.readUInt8(2);
  const version = (second >> 3) & 3;
  const layer = 4 - ((second >> 1) & 3);
  const table = version === 3 ? layer - 1 : Math.min(layer + 2, 4);
  const bits = (kilobits[table]?.[(third >> 4) - 1] ?? 0) * 1000;
  // MPEG-2 halves MPEG-1's sample rates, and 2.5 halves them again.
  const rate = ([44100, 48000, 32000][(third >> 2) & 3] ?? 0) / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const padding = (third >> 1) & 1;
  if (layer === 1) return (Math.floor(12 * bits / rate) + padding) * 4;
  return Math.floor((layer === 3 && version !== 3 ? 72 : 144) * bits / rate) + padding;
}
