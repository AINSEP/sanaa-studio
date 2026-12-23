import { readFileSync, readdirSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';
import { files, source, walk } from './source.mjs';

const featureNames = readdirSync('features', { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
const build = path => JSON.parse(readFileSync(path, 'utf8'));
const known = new Map();
const adapters = new Set();
// Optional modules: features with `kind: "module"`. Only the composition files below may import their entries.
const modules = new Set();
const moduleEntries = { '': 'apps/server/src/composition/modules.ts', '/ui': 'apps/studio/src/module-views.ts' };
// A module's manifest and contracts are pure data any app may read: zod, @sanaa/contracts, shared pure Craft hygiene and each other only.
const moduleDataEntries = ['/manifest', '/contracts'];
const moduleData = /^features\/[^/]+\/(?:manifest|contracts)\.ts$/;
const moduleUiImports = new Set(['react', '@sanaa/contracts', '@sanaa/contracts/browser', '@jini-ai/ui', '../contracts.js', '../manifest.js']);
const errors = [];
// Adapter packages that pure code may import. Command history is a dependency-free undo stack the canvas and project cores
// share; command search is an in-memory ranking of catalog rows the Craft catalogs use. Neither reaches the host.
const coreAdapters = new Set(['packages/command-history', 'packages/command-search']);
// The project feature's OTIO fixture is read through the format adapter it declares as a dev dependency.
const featureTestAdapters = new Set(['features/project packages/project-formats']);
// Jini publishes only the packages that changed, so each package has its own exact pin: its pnpm-workspace override.
// Every workspace dependency and every lockfile copy must match it, which also leaves one copy of each package.
const jiniVersions = new Map([...readFileSync('pnpm-workspace.yaml', 'utf8').matchAll(/^\s+'(@jini-ai\/[\w-]+)': ([\d.]+)$/gm)]
  .map(([, name, version]) => [name, version]));
for (const root of ['features', 'packages', 'apps']) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = join(root, entry.name);
    const manifest = build(join(directory, 'package.json'));
    known.set(manifest.name, { directory, manifest });
    if (root === 'packages' && manifest.kind === 'adapter') adapters.add(directory);
    if (root === 'features' && manifest.kind === 'module') modules.add(directory);
    if (root === 'features') verifyFeature({ manifest, directory });
    errors.push(...pinIssues({ manifest, directory, versions: jiniVersions }));
  }
}
const sources = files();
const fileSet = new Set(sources);

if (import.meta.main) run();

function run() {
  const edges = new Map(sources.map(path => [path, []]));
  for (const path of sources) walk(source(path), node => { collect(path, node, edges); checkModuleUi(path, node); checkModuleData(path, node); });
  detectCycles(edges);
  verifyManifest();
  if (errors.length) process.stderr.write(errors.join('\n') + '\n');
  else process.stdout.write('Import boundaries and composition manifest passed.\n');
  process.exitCode = errors.length ? 1 : 0;
}

function verifyFeature({ manifest, directory }) {
  const entries = Object.keys(manifest.exports ?? {});
  const extra = manifest.kind === 'module' ? entries.filter(entry => !['.', './ui', './testing', './manifest', './contracts'].includes(entry)) : [];
  if (!['feature', 'module'].includes(manifest.kind) || extra.length || entries.length > 5 || !entries.includes('.') || !entries.includes('./testing')) errors.push(directory + ' has an invalid feature API.');
  verifyFeatureDeps({ manifest, directory });
}
function verifyFeatureDeps({ manifest, directory }) {
  for (const dep of Object.keys(manifest.dependencies ?? {})) {
    if (featureNames.includes(dep.replace('@sanaa/', ''))) errors.push(directory + ' declares a feature-to-feature dependency.');
  }
}
/** Apps and packages must match the workspace pins too, not only features. */
export function pinIssues({ manifest, directory, versions }) {
  return Object.entries({ ...manifest.devDependencies, ...manifest.dependencies })
    .filter(([name, version]) => name.startsWith('@jini-ai/') && version !== versions.get(name))
    .map(([name]) => directory + ' has a non-pinned Jini dependency: ' + name + '.');
}
function importSpec(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0];
}
function typeOnly(node) {
  if (ts.isImportDeclaration(node)) return node.importClause?.isTypeOnly === true;
  return ts.isExportDeclaration(node) && node.isTypeOnly;
}
function collect(path, node, edges) {
  const spec = importSpec(node);
  if (!spec || !ts.isStringLiteral(spec)) return;
  const target = resolveTarget(path, spec.text);
  const issue = forbidden({ path, spec: spec.text, target });
  if (issue) errors.push(path + ' → ' + spec.text + ' · ' + issue);
  if (target && fileSet.has(target) && !typeOnly(node)) edges.get(path)?.push(target);
}
function resolveTarget(path, spec) {
  if (spec.startsWith('.')) return normalize(join(dirname(path), spec)).replace(/\.(?:m?js|cjs)$/, extension => extension === '.cjs' ? '.cts' : '.ts')
    .replace(/\.ts$/, extension => fileSet.has(normalize(join(dirname(path), spec)).replace(/\.js$/, '.tsx')) ? '.tsx' : extension);
  const [scope, unit, ...sub] = spec.split('/');
  const pkg = known.get(scope + '/' + unit);
  if (!pkg) return undefined;
  const entry = pkg.manifest.exports?.[sub.length ? './' + sub.join('/') : '.'];
  return typeof entry?.types === 'string' ? join(pkg.directory, entry.types) : pkg.directory + '/!private';
}
function owner(path) { return path?.split('/').slice(0, 2).join('/'); }
function moduleUi(path) { return /^features\/[^/]+\/ui\//.test(path); }
function testPath(path) { return /\/(?:tests|testing)\//.test(path ?? ''); }
function isCore(path) { return /^features\/[^/]+\/(?:[^/]+\.ts$|src\/(?!adapters\/))/.test(path); }
function isFeatureMigration(path) { return /^features\/[^/]+\/migrations\//.test(path); }
export function forbidden({ path, spec, target }) {
  if (spec.startsWith('@xzdarcy/') && path !== 'apps/studio/src/pages/timeline/adapters/xzdarcy/index.tsx') {
    return 'timeline widget imported outside its adapter';
  }
  if (testPath(path)) return featureTestIssue(path, target);
  if (testPath(target)) return 'production imports testing';
  if (target?.endsWith('/!private')) return 'private package entry';
  return checkTopology({ path, spec, from: owner(path), to: owner(target) })
    ?? checkHost({ path, spec, target }) ?? checkDatabase({ path, spec });
}
/** A feature's tests and contract kits stay behind its ports; adapter and app behaviour is tested beside the adapter or app. */
function featureTestIssue(path, target) {
  const from = owner(path), to = owner(target);
  if (!from.startsWith('features/') || featureTestAdapters.has(from + ' ' + to)) return undefined;
  if (to?.startsWith('apps/') || adapters.has(to)) return 'feature test imports an adapter or app';
}
function checkTopology({ path, spec, from, to }) {
  if (from === to || !to) return undefined;
  if (to.startsWith('apps/')) return 'cross-app import';
  if (!to.startsWith('features/')) return undefined;
  if (modules.has(to)) return moduleEdge({ path, spec, to });
  if (to === 'features/canvas' && canvasPortEdge({ path, spec })) return undefined;
  if (!path.startsWith('apps/server/')) return 'feature imported outside apps/server';
  if (spec.startsWith('.')) return 'deep relative feature import';
}
/**
 * A module entry is imported only by its composition file: `.` by the server catalog, `./ui` by Studio's lazy view map.
 * Its pure `./manifest` and `./contracts` entries may be read anywhere in the apps.
 */
function moduleEdge({ path, spec, to }) {
  const entry = spec.slice(known.get(spec.split('/').slice(0, 2).join('/'))?.manifest.name.length ?? spec.length);
  if (!spec.startsWith('.') && moduleDataEntries.includes(entry) && path.startsWith('apps/')) return undefined;
  if (spec.startsWith('.') || moduleEntries[entry] !== path) return 'module imported outside its composition file (' + to + ')';
}
/**
 * Module UI runs in Studio: React, contracts, the Jini UI kit and the module's own data files only; no Node, Electron,
 * other Jini packages, server code or direct network access.
 */
function checkModuleUi(path, node) {
  if (!moduleUi(path) || testPath(path)) return;
  const spec = importSpec(node);
  if (spec && ts.isStringLiteral(spec) && !(moduleUiImports.has(spec.text) || spec.text.startsWith('./'))) {
    errors.push(path + ' → ' + spec.text + ' · module UI may import only react, @sanaa/contracts (and /browser), @jini-ai/ui, its data files and its own ui/ files');
  }
  if (ts.isIdentifier(node) && ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'process', 'require'].includes(node.text)) {
    errors.push(path + ' · module UI calls tools through the host, never ' + node.text);
  }
}
function checkModuleData(path, node) {
  if (!moduleData.test(path)) return;
  const spec = importSpec(node);
  if (path.endsWith('/contracts.ts') && spec && ts.isStringLiteral(spec) && spec.text === '@sanaa/craft/hygiene') return;
  if (spec && ts.isStringLiteral(spec) && !['zod', '@sanaa/contracts', './contracts.js', './manifest.js'].includes(spec.text)) {
    errors.push(path + ' → ' + spec.text + ' · a module manifest or contracts file imports only zod, @sanaa/contracts, pure Craft hygiene and its sibling data file');
  }
}
function isHost(spec) {
  return isBuiltin(spec) || /^(?:(?:electron|react|react-dom)(?:\/|$)|@jini-ai\/)/.test(spec);
}
function checkHost({ path, spec, target }) {
  const host = isHost(spec);
  if (path.startsWith('packages/') && host && !adapters.has(owner(path))) return 'host access in pure contracts';
  if (isCore(path) && (host || target?.includes('/adapters/'))) return 'host access in feature core';
  if (pureImportsAdapter({ path, target })) return 'adapter package in pure code';
  if (isFeatureMigration(path)) return checkMigration({ host, spec, target });
}
function pureImportsAdapter({ path, target }) {
  const from = owner(path), to = owner(target);
  const pure = isCore(path) || (path.startsWith('packages/') && !adapters.has(from));
  return pure && from !== to && adapters.has(to) && !coreAdapters.has(to);
}
function checkMigration({ host, spec, target }) {
  if ((host && !isDatabase(spec)) || moduleUi(target ?? '') || adapters.has(owner(target))) return 'host or UI access in feature migration';
  if (/^(?:electron|react|react-dom)(?:\/|$)/.test(spec)) return 'host or UI access in feature migration';
  if (target?.includes('/adapters/') && !target.includes('/adapters/sql/')) return 'host or UI access in feature migration';
}
function isDatabase(spec) {
  return /^(?:kysely$|node:sqlite$|better-sqlite3$|@jini-ai\/(?:db|[^/]+\/store\/))/.test(spec);
}
function checkDatabase({ path, spec }) {
  const sql = path.includes('/sql/') && !/^apps\/(?:studio|desktop)\//.test(path);
  if (isDatabase(spec) && !isFeatureMigration(path) && !sql) return 'database dependency outside SQL';
}
function detectCycles(graph) {
  const active = new Set();
  const done = new Set();
  const visit = (file, trail) => {
    if (active.has(file)) { errors.push('Runtime import cycle: ' + [...trail, file].join(' -> ')); return; }
    if (done.has(file)) return;
    active.add(file);
    for (const dep of graph.get(file) ?? []) visit(dep, [...trail, file]);
    active.delete(file);
    done.add(file);
  };
  for (const file of graph.keys()) visit(file, []);
}
function verifyManifest() {
  const actual = readFileSync('apps/server/src/composition/manifest.ts', 'utf8');
  for (const feature of featureNames.filter(name => !modules.has('features/' + name))) {
    const path = './slices/' + feature + '.js';
    if (actual.split(path).length !== 2) errors.push('Composition must mount ' + feature + ' exactly once.');
  }
  const lock = readFileSync('pnpm-lock.yaml', 'utf8');
  for (const [, name, version] of lock.matchAll(/@jini-ai\/([\w-]+)@([\d.]+)/g)) {
    if (version !== jiniVersions.get('@jini-ai/' + name)) errors.push('Jini lock mismatch for ' + name + ': ' + version);
  }
}

function canvasPortEdge({ path, spec }) {
  if (spec === '@sanaa/canvas/engine') return /^(apps\/studio\/src\/|packages\/canvas-(konva|sketch)\/)/.test(path);
  return spec === '@sanaa/canvas' && path === 'packages/vector-paper/src/index.ts';
}
