import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** A JPEG made of headers only: SOI, APP0, APP1 and a progressive start-of-frame at byte 44, then EOI. */
export function jpegBytes(width: number, height: number) {
  const segment = (marker: number, body: Buffer) => {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
  };
  const frame = Buffer.alloc(15);
  frame.writeUInt8(8, 0);
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  frame.writeUInt8(3, 5);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    segment(0xe1, Buffer.alloc(20)), segment(0xc2, frame), Buffer.from([0xff, 0xd9]),
  ]);
}

/** An extended-format WebP header (VP8X) with the given canvas size. */
export function webpBytes(width: number, height: number) {
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(22, 4);
  bytes.write('WEBPVP8X', 8, 'latin1');
  bytes.writeUInt32LE(10, 16);
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

export type StandIn = {
  /** `--version` output. */
  version?: string;
  /** Shell for `info`; prints a 30 × 40 size by default. */
  info?: string;
  /** Shell for `run`, with `$out`, `$format` and `$cmds` set; prints one line per command and copies `out.<format>` by default. */
  run?: string;
};

/**
 * Write a `#!/bin/sh` stand-in for photocraft-cli. It runs with an empty `PATH`, so it uses only shell built-ins and
 * absolute tools. Each launch records its arguments in `argv.log`, its first argument in `launches.log` and its
 * `TMPDIR` in `env.log`, all beside the program; `out.png`, `out.jpg` and `out.webp` there are its default outputs.
 */
export async function writeStandIn(path: string, options: StandIn = {}) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const at = (name: string) => "'" + join(directory, name) + "'";
  const lines = [
    '#!/bin/sh',
    'dir=' + at(''),
    'printf "%s\\n" "$1" >> ' + at('launches.log'),
    'printf "%s\\n" "$TMPDIR" > ' + at('env.log'),
    'for a in "$@"; do printf "%s\\n" "$a"; done > ' + at('argv.log'),
    'case "$1" in',
    '  --version) printf "%s\\n" \'' + (options.version ?? 'photocraft-cli 0.24.5 (0000000 2026-01-01)') + '\'; exit 0;;',
    '  info) ' + (options.info ?? 'printf "%s\\n" \'{"width":30,"height":40,"format":"png"}\'') + '; exit $?;;',
    'esac',
    'out=""; format=""; cmds=""; prev=""',
    'for a in "$@"; do',
    '  case "$prev" in --out) out="$a";; --format) format="$a";; --cmd) cmds="$cmds $a";; esac',
    '  prev="$a"',
    'done',
    options.run ?? 'for c in $cmds; do printf \'{"command":"%s","result":null}\\n\' "$c"; done; /bin/cp "$dir/out.$format" "$out"',
    '',
  ];
  await writeFile(path, lines.join('\n'));
  await chmod(path, 0o755);
}

/** Wait until no process has this pid; init may take a moment to reap an orphan. */
export async function gone(pid: number) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try { process.kill(pid, 0); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return;
      throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Process ' + pid + ' is still running.');
}

/** Wait for a program to write a child's pid to `path`. */
export async function waitForPid(path: string) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const text = await readFile(path, 'utf8').catch(() => '');
    if (text) return Number(text);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The program did not start its child.');
}
