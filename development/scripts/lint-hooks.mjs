import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const baseline = new URL('../hooks-baseline.json', import.meta.url);

export function newHookWarnings(warnings, known) {
  const remaining = new Map();
  for (const key of known) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  return warnings.filter(({ key }) => {
    const count = remaining.get(key) ?? 0;
    remaining.set(key, count - 1);
    return count <= 0;
  });
}

function warningEntries(diagnostics) {
  const sources = new Map();
  return diagnostics.map(({ code, filename, labels, message }) => {
    if (!sources.has(filename)) sources.set(filename, readFileSync(filename, 'utf8').split(/\r?\n/));
    const line = labels[0].span.line;
    // Match the source line so inserting lines above a warning does not grant a new warning elsewhere.
    const source = sources.get(filename)[line - 1].trim();
    const key = [filename.replaceAll('\\', '/'), code, message, source].join(' | ');
    return { key, filename, line, code, message };
  });
}

function check() {
  const output = execFileSync(process.execPath, ['node_modules/oxlint/bin/oxlint', '-c', '.oxlintrc-hooks.json', '-f', 'json'], { encoding: 'utf8' });
  const { diagnostics } = JSON.parse(output);
  const warnings = warningEntries(diagnostics);
  const known = JSON.parse(readFileSync(baseline, 'utf8'));
  const added = newHookWarnings(warnings, known);
  for (const { filename, line, code, message } of warnings) {
    process.stderr.write(filename + ':' + line + ' ' + code + ' ' + message + '\n');
  }
  process.stdout.write('React hook warnings: ' + warnings.length + ', new: ' + added.length + '\n');
  for (const { filename, line, code } of added) process.stderr.write('New warning: ' + filename + ':' + line + ' ' + code + '\n');
  process.exitCode = Number(added.length > 0);
}

if (import.meta.main) check();
