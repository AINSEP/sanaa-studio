import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { newHookWarnings } from './lint-hooks.mjs';
import { labelsIn } from './i18n-check.mjs';
import { hasHardcodedStyle } from './style-check.mjs';
import { namedTools, uncalledControls } from './parity-calls.mjs';

const tree = (path, text) => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

test('the catalog check sees braced attributes, t properties and server approval labels', () => {
  const ui = 'apps/studio/src/pages/Example.tsx';
  const jsx = 'const view = <Panel title={"Braced"} label={open ? "Yes" : "No"} detail={name}>{props.t("Called")}</Panel>;';
  assert.deepEqual([...labelsIn(ui, tree(ui, jsx))].sort(), ['Braced', 'Called', 'No', 'Yes']);
  const server = 'apps/server/src/tools/example.ts';
  assert.deepEqual([...labelsIn(server, tree(server, 'const tool = { approvalLabel: "Delete it" };'))], ['Delete it']);
});

test('stylesheets may only take colors and fonts from theme tokens', () => {
  for (const css of ['a { color: #fff; }', 'a { color: rgb(0 0 0); }', 'a { color: oklch(1 0 0); }',
    'a { font: 1rem Arial; }', 'a { font-family: var(--font-ui), serif; }']) assert.equal(hasHardcodedStyle(css), true, css);
  for (const css of ['a { color: var(--fg); }', 'a { font: inherit; }', 'a { font: .8rem/1.4 var(--font-mono); }',
    'a { font-family: var(--font-ui) }', 'a::backdrop { background: rgb(0 0 0 / .5); }']) assert.equal(hasHardcodedStyle(css), false, css);
});

test('a control mapped to a tool that Studio code never names is reported', () => {
  const declared = new Map([['asset.get', ''], ['video.job.get', '']]);
  const named = namedTools(tree('apps/studio/src/pages/Example.ts', "read({ id: 'asset.get' }); log('not.a.tool');"), declared);
  assert.deepEqual([...named], ['asset.get']);
  assert.deepEqual(uncalledControls([{ control: 'Example.tsx open', tool: 'asset.get' },
    { control: 'Example.tsx select', tool: 'video.job.get' }], named), ['Example.tsx select → video.job.get']);
});

test('the hook gate keeps known warnings but rejects new statements and duplicate occurrences', () => {
  const known = { key: 'view.tsx | set-state-in-effect | current statement' };
  const added = { key: 'view.tsx | set-state-in-effect | new statement' };
  assert.deepEqual(newHookWarnings([known], [known.key]), []);
  assert.deepEqual(newHookWarnings([known, added, known], [known.key]), [added, known]);
});

test('Studio browser workflows install Chromium without provisioning the runner again', () => {
  for (const name of ['shell-browser', 'craft-modules']) {
    const workflow = readFileSync(new URL('../../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
    const install = workflow.split('\n').find(line => line.includes('playwright-core install'));
    assert.equal(install?.trim(), '- run: pnpm exec playwright-core install chromium', name);
  }
});
