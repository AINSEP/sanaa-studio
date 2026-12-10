import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { files, source, walk } from './source.mjs';

const dictionary = JSON.parse(readFileSync('apps/studio/src/en.json', 'utf8'));
const keys = new Set();
const moduleUi = /^features\/[^/]+\/ui\//;
const manifests = /^features\/[^/]+\/manifest\.ts$/;
for (const file of files().filter(file => file.startsWith('apps/studio/src/') || moduleUi.test(file))) walk(source(file), node => {
  if (ts.isCallExpression(node) && node.expression.getText() === 't') extract(node.arguments[0]);
  if (ts.isObjectLiteralExpression(node)) extractIconLabel(node);
  if (ts.isJsxAttribute(node) && ['title', 'button', 'label', 'eyebrow', 'subtitle', 'detail'].includes(node.name.getText())) extract(node.initializer);
});
// Module manifests name their catalog label, description, page labels and panel labels; Studio shows each through t().
for (const file of files().filter(file => manifests.test(file))) walk(source(file), node => {
  if (ts.isPropertyAssignment(node) && ['label', 'description'].includes(node.name.getText())) extract(node.initializer);
});
// Tools name the action on the owner's approval card with `approvalLabel`; Studio shows it through t().
for (const file of files().filter(file => /^features\/[^/]+\/src\/[^/]+\.ts$/.test(file))) walk(source(file), node => {
  if (ts.isPropertyAssignment(node) && node.name.getText() === 'approvalLabel') extract(node.initializer);
});
function extractIconLabel(node) {
  if (!node.properties.some(prop => prop.name?.getText() === 'icon')) return;
  for (const prop of node.properties) if (ts.isPropertyAssignment(prop) && prop.name.getText() === 'label') extract(prop.initializer);
}
function extract(node) {
  if (!node) return;
  if (ts.isStringLiteral(node)) keys.add(node.text);
  if (ts.isConditionalExpression(node)) { extract(node.whenTrue); extract(node.whenFalse); }
}
for (const key of keys) assert.equal(typeof dictionary[key], 'string', 'Missing English translation: ' + key);
process.stdout.write('English dictionary contains ' + keys.size + ' static labels.\n');
