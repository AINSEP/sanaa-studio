import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { files, source, walk } from './source.mjs';
import { basename } from 'node:path';
import { controlActions } from '../control-actions.mjs';
import { parity } from '../studio-actions.mjs';

const declared = new Map();
const invocations = new Set();
const controls = new Set();
const routeTools = new Set();
// Studio views and module UI slices both call tools; module lifecycle tools live beside the server lifecycle.
const ui = files().filter(file => file.startsWith('apps/studio/src/') || /^features\/[^/]+\/ui\//.test(file));
const toolFile = /(?:\/tools|studio-tools|direct-tools|^apps\/server\/src\/modules)\.ts$/;
for (const file of files().filter(file => toolFile.test(file))) walk(source(file), node => toolDefinition(node, declared));
for (const file of ui) walk(source(file), node => collectUi({ file, node }));
for (const id of invocations) assert.ok(declared.has(id), 'Unknown Studio tool ID: ' + id);
for (const [surface, actions] of Object.entries(parity)) {
  for (const [id, variants] of Object.entries(actions)) {
    assert.ok(declared.has(id), surface + ' refers to unknown tool ' + id);
    for (const variant of variants) checkVariant({ id, variant, surface });
    routeTools.add(id);
  }
}
for (const id of invocations) assert.ok(routeTools.has(id), 'Studio invoke has no classified route and input variant: ' + id);
assert.deepEqual(JSON.parse(readFileSync('development/parity-baseline.json', 'utf8')), [], 'New parity gaps are not accepted.');
process.stdout.write('Studio parity passed for ' + invocations.size + ' operations and ' + controls.size + ' marked controls.\n');

function toolDefinition(node, map) {
  if (!ts.isCallExpression(node) || node.expression.getText() !== 'defineTool') return;
  const options = node.arguments[0];
  if (!options || !ts.isObjectLiteralExpression(options)) return;
  const entry = options.properties.find(prop => ts.isPropertyAssignment(prop) && prop.name.getText() === 'id');
  const input = options.properties.find(prop => ts.isPropertyAssignment(prop) && prop.name.getText() === 'input');
  if (entry && ts.isStringLiteral(entry.initializer)) map.set(entry.initializer.text, input?.initializer.getText() ?? '');
}
function collectUi({ file, node }) {
  if (ts.isJsxAttribute(node)) checkControl(file, node);
  if (file.endsWith('/pages/timeline/dispatch.ts')) collectTimelineDispatch(node);
  if (!ts.isCallExpression(node)) return;
  const name = node.expression.getText();
  if (['fetch', 'fetcher', 'window.fetch', 'globalThis.fetch'].includes(name)) assert.ok(file.endsWith('/shared/api.ts'), 'UI fetch bypasses StudioApi: ' + file);
  if (name !== 'invoke' && !name.endsWith('.invoke')) return;
  const id = node.arguments[0];
  if (id && ts.isStringLiteral(id)) invocations.add(id.text);
  else assert.ok(timelineInvocation({ file, name, id }) || /\/(hooks|diagnostics|api)\.[a-z]+$/.test(file), 'Dynamic tool call outside approved typed plumbing: ' + file);
}
function collectTimelineDispatch(node) {
  if (ts.isPropertyAssignment(node) && node.name.getText() === 'id' &&
    ts.isReturnStatement(node.parent.parent) && ts.isStringLiteral(node.initializer)) invocations.add(node.initializer.text);
}
function timelineInvocation({ file, name, id }) {
  return file.endsWith('/pages/ProjectTimeline.tsx') && name === 'session.invoke' && id?.getText() === 'call.id';
}
function checkControl(file, node) {
  if (!/^on(?:Click|Press|Submit|Change|Pointer|Drag|Drop|Key|Input)/.test(node.name.getText())) return;
  const binding = node.initializer?.expression;
  assert.ok(binding, 'Unnamed Studio control behavior: ' + file);
  controls.add(file + ':' + node.getStart());
  const handlers = controlActions[file] ?? controlActions[basename(file)] ?? {};
  const check = name => {
    const mapping = handlers[name];
    assert.ok(mapping, 'Unclassified Studio control action: ' + file + ' ' + name);
    const tool = mapping.replace(/^human-decision:/, '');
    if (!tool.startsWith('transport:')) assert.ok(declared.has(tool), 'Control uses missing tool: ' + tool);
  };
  if (!ts.isFunctionLike(binding)) { check(binding.getText()); return; }
  let calls = 0;
  walk(binding, child => {
    if (ts.isCallExpression(child)) { calls++; check(child.expression.getText()); }
    if (ts.isBinaryExpression(child) && child.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      assert.fail('State write inside a Studio control: ' + file);
    }
  });
  assert.ok(calls, 'Studio control has no mapped behavior: ' + file);
}
function checkVariant({ id, variant, surface }) {
  assert.ok(variant.length > 0, surface + ' must name the input variant for ' + id);
  const schema = declared.get(id);
  assert.ok(schema, id + ' should publish schema metadata.');
}
