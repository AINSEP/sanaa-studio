import { redactSecrets, type SecretRedactionPattern } from '@jini-ai/core/redaction';
import { escapeRegExp } from '@jini-ai/core/text';

const extraPatterns: readonly SecretRedactionPattern[] = [
  { name: 'path', regex: /(["'])(?:file:\/\/|[a-zA-Z]:[\\/]|\\\\|\/)[^\r\n]*?\1/g },
  // An unquoted path can contain spaces, so keep only the diagnostic text preceding it.
  { name: 'path', regex: /(?<![\w+/-])(?:file:\/\/|[a-zA-Z]:[\\/]|\\\\|\/)[^\r\n"'<>]*/g },
  { name: 'key', regex: /(?<![A-Za-z0-9])sk-[\w-]{6,}/g },
  { name: 'token', regex: /[A-Za-z0-9+/_-]{32,}={0,2}/g },
];

export function incidentDetail(error: unknown, env?: NodeJS.ProcessEnv) {
  const input = error instanceof Error ? error.name + ': ' + error.message : 'Unknown error';
  const values = new Set([...Object.values(process.env), ...Object.values(env ?? {})]);
  const exactSecrets = [...values].filter((value): value is string => typeof value === 'string' && value.length > 0);
  const environmentPatterns = exactSecrets.map(value => ({ name: 'env', regex: environmentPattern(value) }));
  // Redact before taking the first line so multiline environment values are matched in full.
  const [firstLine = ''] = redactSecrets({ input }, { exactSecrets, extraPatterns: [...extraPatterns, ...environmentPatterns] })
    .split(/\r\n?|\n/, 1);
  return firstLine.slice(0, 500);
}

/** Long values match anywhere; short ones only as whole words, so values like "1" or "C" leave diagnostics readable. */
function environmentPattern(value: string) {
  const text = escapeRegExp({ text: value });
  return new RegExp(value.length >= shortValue ? text : '(?<![A-Za-z0-9])' + text + '(?![A-Za-z0-9])', 'g');
}

const shortValue = 8;
