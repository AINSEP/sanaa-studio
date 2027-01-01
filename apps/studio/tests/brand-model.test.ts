import assert from 'node:assert/strict';
import test from 'node:test';
import { useBrand } from '../src/pages/brand-model.js';
import type { Session } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

const kit = { id: crypto.randomUUID(), revision: 0, name: 'Acme', logos: [], palette: [], fonts: [], voice: '' };
const replies: Record<string, unknown> = { 'brand.list': { items: [kit], activeId: kit.id }, 'brand.get': kit };

async function save(entries: [string, string][]) {
  const notices: string[] = [];
  const api = { invoke: async (id: string) => ({ ok: true, value: replies[id] }) };
  const session = { api, stamp: 0, invoke: async () => undefined, setNotice: (notice: string) => notices.push(notice) };
  const hook = runHook(() => useBrand(session as unknown as Session, () => key => key));
  await hook.settle();
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  await hook.current.save(data);
  hook.unmount();
  return notices[0];
}

const many = (key: string) => Array.from({ length: 241 }, () => [key, crypto.randomUUID()] as [string, string]);
const name: [string, string] = ['name', 'Acme'];

test('a refused brand kit names the field to fix', async () => {
  assert.match(await save([['name', '  ']]) ?? '', /brand kit name/);
  assert.match(await save([name, ...many('logos')]) ?? '', /240 logos/);
  assert.match(await save([name, ...many('fonts')]) ?? '', /240 fonts/);
  assert.match(await save([name, ['voice', 'a'.repeat(4001)]]) ?? '', /voice and tone/);
  assert.match(await save([name, ['palette', 'Ink = #000000\n'.repeat(241)]]) ?? '', /240 named colors/);
  assert.match(await save([name, ['palette', 'Ink = black']]) ?? '', /name = #RRGGBB/);
});

test('a bare hex code cannot silently become its own truncated palette name', async () => {
  assert.match(await save([name, ['palette', 'Ink = #000000\n#123456']]) ?? '', /name = #RRGGBB/);
});
