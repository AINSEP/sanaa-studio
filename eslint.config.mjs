import ts from '@typescript-eslint/parser';
import sonarjs from 'eslint-plugin-sonarjs';

export default [
  { ignores: ['**/dist/**', '**/out/**', '**/node_modules/**', '.cache/**', 'AI-Dev-Shop/**', 'ADS-memory/**', 'research/**'] },
  {
    files: ['{apps,features,packages,development}/**/*.{ts,tsx,cts,mjs}'],
    languageOptions: { parser: ts, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { sonarjs },
    rules: {
      complexity: ['error', 10],
      'sonarjs/cognitive-complexity': ['error', 10],
      'max-depth': ['error', 3],
      'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
      'max-lines': ['warn', { max: 500, skipBlankLines: true }],
      'max-params': ['error', 3],
      'no-empty': ['error', { allowEmptyCatch: false }],
    },
  },
];
