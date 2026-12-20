import { redactDiagnosticDetail } from '@jini-ai/core/redaction';

export function incidentDetail(error: unknown, env?: NodeJS.ProcessEnv) {
  const input = error instanceof Error ? error.name + ': ' + error.message : 'Unknown error';
  const environmentValues = [...Object.values(process.env), ...Object.values(env ?? {})];
  const exactSecrets = environmentValues.filter((value): value is string => typeof value === 'string' && value.length > 0);
  return redactDiagnosticDetail({ input }, { environmentValues, exactSecrets, maxLength: 500 });
}
