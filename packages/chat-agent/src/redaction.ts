import { redactDiagnosticDetail, redactSecrets } from '@jini-ai/core/redaction';

export function incidentDetail(error: unknown, env?: NodeJS.ProcessEnv) {
  const input = error instanceof Error ? error.name + ': ' + error.message : 'Unknown error';
  return redactLine(input, secretValues(env));
}

/**
 * The newest lines of CLI output, redacted and joined into one. Each line is redacted on its own because Jini's path
 * rule consumes the rest of its line. Values that span lines are removed first, while the text is still whole.
 */
export function cliText(text: string, env: NodeJS.ProcessEnv, secrets: string[]) {
  const values = [...secretValues(env), ...secrets];
  const spanning = [...secrets, ...values.filter(value => value.includes('\n'))];
  return redactSecrets({ input: text }, { exactSecrets: spanning }).split(/[\r\n]+/).map(line => line.trim()).filter(Boolean)
    .slice(-20).map(line => redactLine(line, values)).join(' | ');
}

function secretValues(env?: NodeJS.ProcessEnv) {
  return [...Object.values(process.env), ...Object.values(env ?? {})]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
}

function redactLine(input: string, values: string[]) {
  return redactDiagnosticDetail({ input }, { environmentValues: values, exactSecrets: values, maxLength: 500 });
}
