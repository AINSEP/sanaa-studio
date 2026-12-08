// The dependency-free FFmpeg build supplies the source pixels, but has no PNG or WebP encoder.
import { crc32, deflateSync } from 'node:zlib';

function pngChunk(name, data) {
  const typeAndData = Buffer.concat([Buffer.from(name), data]);
  const size = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([size, typeAndData, checksum]);
}

export function png(rgba, { width, height }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const row = width * 4;
  const pixels = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(pixels, y * (row + 1) + 1, y * row, (y + 1) * row);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function bits() {
  const bytes = [];
  let byte = 0, offset = 0;
  return {
    put(value, count) {
      for (let bit = 0; bit < count; bit++) {
        byte |= ((value >> bit) & 1) << offset++;
        if (offset === 8) { bytes.push(byte); byte = 0; offset = 0; }
      }
    },
    finish() { return Buffer.from(offset ? [...bytes, byte] : bytes); },
  };
}

function prefix(put, one, two) {
  put(1, 1); // VP8L simple prefix code.
  put(two === undefined ? 0 : 1, 1);
  put(one > 1 ? 1 : 0, 1);
  put(one, one > 1 ? 8 : 1);
  if (two !== undefined) put(two, 8);
}

// RFC 9649 VP8L, deliberately limited to a two-colour test pattern without alpha.
export function binaryWebp(gray, { width, height }) {
  const { put, finish } = bits();
  put(0x2f, 8);
  put(width - 1, 14);
  put(height - 1, 14);
  put(0, 7); // Alpha, version, transforms, cache, meta-prefix.
  prefix(put, 24, 228);
  prefix(put, 24, 180);
  prefix(put, 44, 254);
  prefix(put, 255);
  prefix(put, 0);
  for (const sample of gray) put(sample >= 128 ? 7 : 0, 3);
  const image = finish();
  const container = Buffer.alloc(20);
  container.write('RIFF');
  container.writeUInt32LE(12 + image.length + (image.length % 2), 4);
  container.write('WEBPVP8L', 8);
  container.writeUInt32LE(image.length, 16);
  return Buffer.concat([container, image, Buffer.alloc(image.length % 2)]);
}
