import assert from 'node:assert/strict';
import test from 'node:test';
import { builtinRoutes, createRouteTable } from '@sanaa/contracts';
import { pageTitle } from '../src/shell/page-title.js';

test('each page has its own document title', () => {
  const table = createRouteTable(builtinRoutes);
  const t = (key: string) => key;
  assert.equal(pageTitle({ table, page: '/library', t }), 'Library · Sanaa Studio');
  assert.equal(pageTitle({ table, page: '/activity', t }), 'Activity · Sanaa Studio');
  assert.equal(pageTitle({ table, page: undefined, t }), 'Sanaa Studio');
});
