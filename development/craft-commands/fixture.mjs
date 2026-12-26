import { copyFile, lstat, open, readFile, realpath, writeFile } from 'node:fs/promises';
import { checkOutput, createSource } from '../../apps/server/tests/fixtures/craft-live-media.ts';
import { isAbsolute, join, resolve, relative } from 'node:path';
import { projectEngine } from '../../apps/server/src/adapters/media/projects.ts';
import { inspectHandle } from '../../apps/server/src/adapters/media/inspect.ts';
import { readImageHeader } from '../../apps/server/src/adapters/craft/image-header.ts';
import { digest } from './catalog.mjs';

export async function preparedMedia(directory, names) {
  const media = new Map();
  for (const source of names) {
    const bytes = await createSource({ source }, directory);
    const path = join(directory, 'fixture-' + source);
    await writeFile(path, bytes, { flag: 'wx' });
    media.set(source, path);
  }
  return async ({ input, output }) => {
    const paths = {};
    for (const [name, path] of media) {
      paths[name] = join(input, name);
      await copyFile(path, paths[name]);
    }
    return { input: paths, output };
  };
}

export async function verifyFile(engine, output, { file, mime, name = file, includes }) {
  const path = resolve(output, file);
  if (isAbsolute(file) || relative(output, path) !== file || file.split('/').includes('..')) throw new Error('Expected a file inside the output folder.');
  const info = await lstat(path);
  if (!info.isFile() || info.size === 0 || info.size > 16 * 1024 * 1024) throw new Error('Expected a small, nonempty regular file.');
  if (await realpath(path) !== path) throw new Error('The output path contains a symbolic link.');
  const bytes = await readFile(path);
  await checkContents({ engine, mime, name, includes }, path, bytes);
  const header = mime.startsWith('image/') ? await readImageHeader(path) : undefined;
  const dimensions = header && [header.width, header.height];
  return { file, mime, bytes: bytes.length, sha256: digest(bytes), ...(dimensions ? { dimensions } : {}) };
}

async function checkContents({ engine, mime, name, includes }, path, bytes) {
  switch (mime) {
    case 'application/x-craft-project':
    case 'application/vnd.storyteller.deckcraft+zip':
    case 'application/vnd.designcraft+zip':
      return checkNative({ engine, mime, name }, { path, bytes });
    case 'audio/midi':
      if (bytes.length < 22 || bytes.toString('ascii', 0, 4) !== 'MThd' ||
        bytes.readUInt16BE(10) < 1 || bytes.toString('ascii', 14, 18) !== 'MTrk') throw new Error('Expected a MIDI header and track.');
      return;
    case 'application/json': {
      const value = JSON.parse(bytes);
      if (!value || typeof value !== 'object' || !Object.keys(value).length) throw new Error('Expected nonempty structured JSON.');
      return;
    }
    case 'text/plain': {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!text.trim() || includes && !text.includes(includes)) throw new Error('The output did not contain the expected text.');
      return;
    }
    case 'text/x-obj': {
      const text = bytes.toString('utf8');
      if (!/^v\s+[-\d.]/m.test(text) || !/^f\s+\d/m.test(text)) throw new Error('Expected mesh vertices and faces.');
      return;
    }
    case 'image/svg+xml':
      if (!/<svg[\s>][\s\S]*<(?:path|rect|circle|ellipse|g|text|polygon|polyline|line|image)[\s>]/i.test(bytes.toString('utf8'))) {
        throw new Error('Expected an SVG with graphical content.');
      }
      return;
    default: await checkOutput({ engine: '', mime }, { path, bytes });
  }
}

async function checkNative({ engine, mime, name }, { path, bytes }) {
  if (projectEngine(bytes, name) !== engine) throw new Error('The project signature does not identify the expected engine.');
  if (engine === 'materialcraft' || engine === 'texturecraft') return checkOutput({ engine, mime }, { path, bytes });
  if (bytes.subarray(0, 2).toString('ascii') === 'PK') {
    // The library keeps a file without its extension, so the product's check is given the asset's name.
    const handle = await open(path);
    const observed = await inspectHandle(handle, { name }).finally(() => handle.close());
    if (![mime, 'application/zip', 'application/x-craft-project'].includes(observed.mime)) {
      throw new Error('The project archive does not match its expected type.');
    }
    return;
  }
  const data = JSON.parse(bytes);
  if (!data || typeof data !== 'object' || Object.keys(data).length < 2) throw new Error('The native project has no structured contents.');
}
