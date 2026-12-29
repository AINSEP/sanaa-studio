import { randomUUID } from 'node:crypto';
import type { FatalCrashReporter, ProcessCrashSignal } from '@jini-ai/core/contracts/observability-module';

export function watchFatalCrash(input: { fatal?: FatalCrashReporter; appVersion?: string; role?: string }) {
  const { fatal, appVersion, role } = input;
  const report = (error: unknown, reason: ProcessCrashSignal['reason']) => {
    if (!fatal || !role) return;
    fatal.reportFatal({ crash: {
      kind: 'process_crash', crashId: randomUUID(), at: Date.now(), role,
      launchId: null, appVersion: appVersion ?? null, reason, exitCode: null,
    }, error });
  };
  const monitor: NodeJS.UncaughtExceptionListener = (error, origin) => report(error, origin);
  if (fatal && role) process.on('uncaughtExceptionMonitor', monitor);
  return { report, dispose: () => process.off('uncaughtExceptionMonitor', monitor) };
}
