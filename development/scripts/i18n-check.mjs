import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { files, source, walk } from './source.mjs';

const moduleUi = /^features\/[^/]+\/ui\//;
const manifests = /^features\/[^/]+\/manifest\.ts$/;
const toolSources = /^(?:features\/[^/]+|apps\/server)\/(?:.+\/)?[^/]+\.ts$/;
const labelAttributes = ['title', 'button', 'label', 'eyebrow', 'subtitle', 'detail'];

/** The static labels one source file shows through t(). */
export function labelsIn(path, tree) {
  const keys = new Set();
  const extract = node => {
    if (!node) return;
    if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) extract(node.expression);
    if (ts.isStringLiteralLike(node)) keys.add(node.text);
    if (ts.isConditionalExpression(node)) { extract(node.whenTrue); extract(node.whenFalse); }
  };
  // The module contract writes the notice every job page shows.
  const shown = path.startsWith('apps/studio/src/') || moduleUi.test(path) || path === 'packages/contracts/src/modules.ts';
  walk(tree, node => {
    if (shown) extractUi(node, extract);
    // Module manifests name their catalog label, description, page labels and panel labels; Studio shows each through t().
    if (manifests.test(path)) extractProperty(node, ['label', 'description'], extract);
    // Tools name the action on the owner's approval card with `approvalLabel`; Studio shows it through t().
    if (toolSources.test(path)) extractProperty(node, ['approvalLabel'], extract);
    // Tools also give the card its sentence, as a `sentence` field or as the first argument of `unread`.
    if (toolSources.test(path)) extractSentence(node, extract);
  });
  return keys;
}
function extractUi(node, extract) {
  if (ts.isCallExpression(node) && translates(node.expression)) extract(node.arguments[0]);
  if (ts.isObjectLiteralExpression(node) && node.properties.some(prop => prop.name?.getText() === 'icon')) {
    for (const prop of node.properties) extractProperty(prop, ['label'], extract);
  }
  if (ts.isJsxAttribute(node) && labelAttributes.includes(node.name.getText())) extract(node.initializer);
}
function extractSentence(node, extract) {
  extractProperty(node, ['sentence'], extract);
  if (ts.isCallExpression(node) && node.expression.getText() === 'unread') extract(node.arguments[0]);
}
function translates(callee) {
  return (ts.isPropertyAccessExpression(callee) ? callee.name : callee).getText() === 't';
}
function extractProperty(node, names, extract) {
  if (ts.isPropertyAssignment(node) && names.includes(node.name.getText())) extract(node.initializer);
}

function run() {
  const dictionary = JSON.parse(readFileSync('apps/studio/src/en.json', 'utf8'));
  const keys = new Set(files().filter(file => !/\/(?:tests|testing)\//.test(file)).flatMap(file => [...labelsIn(file, source(file))]));
  for (const key of keys) assert.equal(typeof dictionary[key], 'string', 'Missing English translation: ' + key);
  process.stdout.write('English dictionary contains ' + keys.size + ' static labels.\n');
}

if (import.meta.main) run();
