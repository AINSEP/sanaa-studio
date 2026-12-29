import { isCredentialEnvName } from '@jini-ai/agent-runtime/provider-env';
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

/**
 * A reset time already matched as a date, clock time and time zone, shown in the chat. Only credential-named values
 * are withheld from it: ordinary settings (a shell level of 3, TZ) would otherwise blank parts of every time.
 */
export function resetTimeText(time: string, env: NodeJS.ProcessEnv, secrets: string[]) {
  return redactLine(time, [...credentialEnvironmentValues(process.env, env), ...secrets]);
}

export function credentialEnvironmentValues(...environments: NodeJS.ProcessEnv[]) {
  return environments.flatMap(source => Object.entries(source))
    .flatMap(([name, value]) => value && isCredentialEnvName({ name }) ? [value] : []);
}

function secretValues(env?: NodeJS.ProcessEnv) {
  return [...Object.values(process.env), ...Object.values(env ?? {})]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
}

function redactLine(input: string, values: string[]) {
  return redactDiagnosticDetail({ input }, { environmentValues: values, exactSecrets: values, maxLength: 500 });
}
