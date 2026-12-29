import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { allowedSurfaces } from './shell-allowed.mjs';
import { shellFixture } from './shell-fixture.mjs';
import { approvalAndFailure, fill, moduleManifests, standInEditors, withModules } from './shell-sweep-fixture.mjs';
import { settle, walkPage, walkRequest, walkShell } from './shell-sweep-walk.mjs';
import { launchBrowser, startStudio } from './studio.ts';

const review = new URL('./shell-review/', import.meta.url);
const scanner = fileURLToPath(new URL('./shell-scan-page.js', import.meta.url));
const widths = [1440, 900];
const atOnce = 4;

/** Findings merged over cases: one line for each place and colour, with where it showed. */
function collector() {
  const found = new Map();
  let told = 0;
  return {
    fresh() {
      const keys = [...found.keys()].slice(told);
      told = found.size;
      return keys;
    },
    add(label, finding) {
      const key = [label.split(' ')[0], finding.kind, finding.where, finding.detail].join(' | ');
      const entry = found.get(key) ?? { text: finding.text, seen: new Set() };
      entry.seen.add(label);
      found.set(key, entry);
    },
    lines: () => [...found].sort(([a], [b]) => a.localeCompare(b)).map(([key, { text, seen }]) =>
      key + (text ? ' | "' + text + '"' : '') + ' | ' + seen.size + ' views, e.g. ' + [...seen].slice(0, 3).join('; ')),
  };
}

function looker({ page, label, scheme, findings }) {
  let shot = 0;
  return async view => {
    await settle(page);
    const options = { light: scheme === 'light', allowed: allowedSurfaces };
    const name = label + ' ' + view;
    for (const finding of await page.evaluate(input => window.studioScan(input), options)) findings.add(name, finding);
    const file = name.replace(/[^a-z0-9]+/gi, '-').slice(0, 90) + '-' + ++shot + '.png';
    await page.screenshot({ path: fileURLToPath(new URL(file, review)), animations: 'disabled' });
  };
}

async function runCase(shared, { scheme, width, item }) {
  const context = await shared.browser.newContext({ viewport: { width, height: 900 }, locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce' });
  // The theme stays in the first word, so each theme's findings are listed apart.
  const label = [item.theme ? scheme + '-' + item.theme : scheme, width, shared.state, item.name].join(' ');
  try {
    await context.addInitScript({ path: scanner });
    await withModules(context, shared.manifests);
    if (item.standIn !== false) await standInEditors(context, shared.manifests);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await shellFixture(page, scheme, item.theme);
    await item.prepare?.(page);
    await page.goto(shared.address + item.path);
    await page.locator('.studio-main').waitFor();
    await item.walk(page, looker({ page, label, scheme, findings: shared.findings }));
    shared.views.add(item.name);
  } catch (error) {
    shared.findings.add(label, { kind: 'case failed', where: item.name, detail: String(error.message).split('\n').slice(0, 3).join(' ') });
  } finally {
    // A registry poll can still be reading the intercepted response after the last screenshot.
    try { await context.unrouteAll({ behavior: 'wait' }); }
    finally { await context.close(); }
  }
}

/** One browser, a fresh context for each case, a few at once. */
async function runAll(shared, cases) {
  const queue = [...cases];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await runCase(shared, next);
  };
  const started = Date.now();
  await Promise.all(Array.from({ length: atOnce }, worker));
  const { scheme, width } = cases[0];
  // A job that runs out of time still says how far it got and what it had found.
  console.log([scheme, width, shared.state, cases.length + ' cases', Math.round((Date.now() - started) / 1000) + ' s'].join(' '));
  console.log(shared.findings.fresh().join('\n'));
}

const pageItem = path => ({ name: path, path, walk: walkPage });

function emptyItems(routes) {
  const editors = routes.filter(route => route.editor);
  const chrome = ['/plugins', editors.find(route => route.editor.light)?.path, editors.find(route => !route.editor.light)?.path];
  return [
    ...routes.map(route => pageItem(route.path)),
    ...chrome.filter(Boolean).map(path => ({ name: 'around ' + path, path, walk: walkShell })),
    ...editors.map(route => ({ name: 'not installed ' + route.path, path: route.path, standIn: false, walk: (_page, look) => look('page') })),
    { name: 'request and toast', path: '/library', prepare: approvalAndFailure, walk: walkRequest },
  ];
}

/** The other two designs change the colours only, so the shell and the busiest pages stand for them. */
const themedItems = ['paper', 'graphite'].flatMap(theme => [
  { name: 'around /plugins', path: '/plugins', walk: walkShell },
  ...['/library', '/canvas', '/brand', '/settings'].map(pageItem),
].map(item => ({ ...item, theme })));

const casesFor = (schemes, sizes, items) => schemes.flatMap(scheme => sizes.flatMap(width => items.map(item => ({ scheme, width, item }))));

async function start(t) {
  await mkdir('.cache', { recursive: true });
  await mkdir(review, { recursive: true });
  const data = await mkdtemp(resolve('.cache/shell-sweep-'));
  const studio = await startStudio(data);
  t.after(async () => {
    await studio.stop();
    await rm(data, { recursive: true, force: true });
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  return { data, studio, browser };
}

test('every Studio surface and text keeps to the page colours', { timeout: 540_000 }, async t => {
  const { data, studio, browser } = await start(t);
  const manifests = await moduleManifests();
  const registry = await (await fetch(studio.address + '/api/registry')).json();
  const routes = [...registry.routes, ...manifests.flatMap(manifest => manifest.routes)];
  const shared = { browser, address: studio.address, manifests, findings: collector(), views: new Set(), state: 'empty' };
  const items = emptyItems(routes);
  for (const scheme of ['light', 'dark']) await runAll(shared, casesFor([scheme], widths, items));
  await fill(studio, data);
  shared.state = 'filled';
  const filled = routes.filter(route => route.kind === 'workspace' && !route.path.startsWith('/modules/')).map(route => pageItem(route.path));
  for (const scheme of ['light', 'dark']) await runAll(shared, casesFor([scheme], [1440], [...filled, pageItem('/activity')]));
  for (const scheme of ['light', 'dark']) await runAll(shared, casesFor([scheme], [1440], themedItems));
  const lines = shared.findings.lines();
  const report = ['Visited: ' + [...shared.views].sort().join(', '), ...lines].join('\n');
  await writeFile(new URL('findings.txt', review), report + '\n');
  console.log(report);
  assert.equal(lines.length, 0, lines.length + ' findings, listed above and in shell-review/findings.txt');
});
