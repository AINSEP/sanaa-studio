import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { canvasShortcutTools } from '@sanaa/contracts';
import { files, source, walk } from './source.mjs';
import { namedTools, uncalledControls } from './parity-calls.mjs';
import { basename } from 'node:path';
import { controlActions } from '../control-actions.mjs';
import { parity } from '../studio-actions.mjs';

const declared = new Map();
const invocations = new Set();
const controls = new Set();
const mapped = [];
const named = new Set(Object.values(canvasShortcutTools));
const routeTools = new Set();
// The only files that pass a tool ID through: a new one is a new plumbing path, to be listed here on purpose.
const dynamicCallers = new Set(['apps/studio/src/editor-frame/hooks.ts', 'apps/studio/src/pages/craft-documents/hooks.ts',
  'apps/studio/src/pages/canvas-documents.ts', 'apps/studio/src/pages/canvas-edit-model.ts', 'apps/studio/src/pages/canvas-interaction.ts',
  'apps/studio/src/shared/diagnostics.tsx', 'apps/studio/src/shared/hooks.ts', 'apps/studio/src/shared/job-events.ts',
  // Runs the tool a module's `create` entry names; collectCreateEntry checks those IDs where they are written.
  'apps/studio/src/editor-frame/create.ts']);
// Studio views and module UI slices both call tools; module lifecycle tools live beside the server lifecycle.
const ui = files().filter(file => file.startsWith('apps/studio/src/') || /^features\/[^/]+\/ui\//.test(file));
const manifests = new Map();
const craftFactories = new Map([
  ['jobTools', factoryInputs('packages/craft/src/job.ts', 'jobTools')],
  ['catalogTools', factoryInputs('packages/craft/src/catalog.ts', 'catalogToolset')],
]);
for (const file of files().filter(file => /^features\/[^/]+\/manifest\.ts$/.test(file))) {
  walk(source(file), node => rememberNamespace(file, node));
}
const toolFile = /(?:\/tools|studio-tools|desktop-update-tools|direct-tools|^apps\/server\/src\/modules)\.ts$/;
for (const file of files().filter(file => toolFile.test(file))) walk(source(file), node => {
  toolDefinition(node, declared);
  collectCraftTools(file, node);
});
for (const file of ui) {
  const tree = source(file);
  for (const id of namedTools(tree, declared)) named.add(id);
  walk(tree, node => {
    collectUi({ file, node });
    collectCreateEntry(file, node);
  });
}
assert.deepEqual(uncalledControls(mapped, named), [], 'Controls are mapped to tools Studio never calls.');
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

function rememberNamespace(file, node) {
  if (!ts.isPropertyAssignment(node) || node.name.getText() !== 'toolNamespace' || !ts.isStringLiteral(node.initializer)) return;
  manifests.set(file.split('/').slice(0, 2).join('/'), node.initializer.text);
}

/** Craft factories register tools under the module's manifest namespace when called without a prefix. */
function collectCraftTools(file, node) {
  if (!ts.isCallExpression(node) || node.arguments.length || !ts.isPropertyAccessExpression(node.expression)) return;
  const namespace = manifests.get(file.split('/').slice(0, 2).join('/'));
  const inputs = craftFactories.get(node.expression.name.text);
  if (!namespace || !inputs) return;
  for (const [suffix, schema] of inputs) declared.set(namespace + suffix, schema);
}

function factoryInputs(file, name) {
  const schemas = new Map();
  walk(source(file), node => {
    if (!ts.isFunctionDeclaration(node) || node.name?.text !== name || !node.body) return;
    walk(node.body, expression => {
      const { id, input } = declarationOf(expression);
      if (id && ts.isBinaryExpression(id) && id.left.getText() === 'prefix' && ts.isStringLiteral(id.right)) {
        schemas.set(id.right.text, input);
      }
    });
  });
  return schemas;
}

function toolDefinition(node, map) {
  const { id, input } = declarationOf(node);
  if (id && ts.isStringLiteral(id)) map.set(id.text, input);
}

function declarationOf(node) {
  if (!ts.isCallExpression(node) || node.expression.getText() !== 'defineTool') return {};
  const options = node.arguments[0];
  if (!options || !ts.isObjectLiteralExpression(options)) return {};
  const entry = options.properties.find(prop => ts.isPropertyAssignment(prop) && prop.name.getText() === 'id');
  const input = options.properties.find(prop => ts.isPropertyAssignment(prop) && prop.name.getText() === 'input');
  return { id: entry?.initializer, input: input?.initializer.getText() ?? '' };
}
function collectUi({ file, node }) {
  if (ts.isJsxAttribute(node)) checkControl(file, node);
  if (file.endsWith('/pages/timeline/dispatch.ts')) collectTimelineDispatch(node);
  if (!ts.isCallExpression(node)) return;
  const name = node.expression.getText();
  if (['fetch', 'fetcher', 'window.fetch', 'globalThis.fetch'].includes(name)) assert.ok(file.endsWith('/shared/api.ts'), 'UI fetch bypasses StudioApi: ' + file);
  if (name !== 'invoke' && !name.endsWith('.invoke')) return;
  const argument = node.arguments[0];
  const id = invocationId(file, argument);
  if (id) invocations.add(id);
  else assert.ok(timelineInvocation({ file, name, id: argument }) || dynamicCallers.has(file), 'Dynamic tool call outside approved typed plumbing: ' + file);
}
function invocationId(file, argument) {
  if (argument && ts.isStringLiteral(argument)) return argument.text;
  if (canvasShortcutInvocation(file, argument)) return canvasShortcutTools[argument.name.text];
}
function canvasShortcutInvocation(file, id) {
  return file.endsWith('/pages/canvas-basics-model.ts') && id && ts.isPropertyAccessExpression(id)
    && id.expression.getText() === 'canvasShortcutTools' && Object.hasOwn(canvasShortcutTools, id.name.text);
}
function collectTimelineDispatch(node) {
  if (ts.isPropertyAssignment(node) && node.name.getText() === 'id' &&
    ts.isReturnStatement(node.parent.parent) && ts.isStringLiteral(node.initializer)) invocations.add(node.initializer.text);
}
function timelineInvocation({ file, name, id }) {
  return file.endsWith('/pages/ProjectTimeline.tsx') && name === 'session.invoke' && id?.getText() === 'call.id';
}
/** A `create` entry's tools are called through a variable, so their IDs are checked where the module names them. */
function collectCreateEntry(file, node) {
  if (file !== 'apps/studio/src/module-views.ts' || !ts.isPropertyAssignment(node) || node.name.getText() !== 'create') return;
  invocations.add(createToolId(node.initializer, 'tool'));
  // A job is read through the shared job stream, which needs no route variant, so it only has to exist.
  const jobTool = createToolId(node.initializer, 'jobTool');
  assert.ok(declared.has(jobTool), 'Unknown Studio tool ID: ' + jobTool);
}
function createToolId(entry, key) {
  const value = entry.properties?.find(prop => ts.isPropertyAssignment(prop) && prop.name.getText() === key)?.initializer;
  assert.ok(value && ts.isStringLiteral(value), 'A create entry must name its ' + key + ' as a string.');
  return value.text;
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
    if (tool.startsWith('transport:')) return;
    assert.ok(declared.has(tool), 'Control uses missing tool: ' + tool);
    mapped.push({ control: file + ' ' + name, tool });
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
