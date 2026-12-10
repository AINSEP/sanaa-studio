import { ESLint } from 'eslint';
import { globSync, readFileSync } from 'node:fs';

const eslint = new ESLint();
const results = await eslint.lintFiles(['apps', 'features', 'packages', 'development/scripts', 'development/fixtures', 'development/test-support']);
const formatter = await eslint.loadFormatter('stylish');
process.stdout.write(formatter.format(results));
const themeFile = /^apps\/studio\/src\/themes\/(paper|ember|graphite)\/theme\.css$/;
const forbiddenStyle = /#[\da-f]{3,8}\b|font-family\s*:[^;{}]+/i;
const badStyles = globSync(['apps/studio/src/**/*.css', 'features/*/ui/**/*.css']).filter(path => {
  if (themeFile.test(path)) return false;
  const css = readFileSync(path, 'utf8').replace(/font-family\s*:\s*var\([^)]*\)\s*;?/g, '');
  return forbiddenStyle.test(css);
});
const hardcodedColors = globSync(['apps/studio/src/**/*.ts', 'apps/studio/src/**/*.tsx', 'features/*/ui/**/*.ts', 'features/*/ui/**/*.tsx']).filter(path =>
  /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/i.test(readFileSync(path, 'utf8')));
for (const path of hardcodedColors) process.stderr.write(path + ' must source UI colors from theme tokens or import document defaults.\n');
for (const path of badStyles) process.stderr.write(path + ' must use Jini theme tokens for color and font family.\n');
process.exitCode = results.some(result => result.errorCount > 0) || badStyles.length > 0 || hardcodedColors.length > 0 ? 1 : 0;
