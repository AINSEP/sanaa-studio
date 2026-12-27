import { readPreferenceValue, writePreferenceValue } from '@jini-ai/desktop-host/electron/preferences';
import { createDurableJsonFile, createNodeDurableJsonPorts } from '@jini-ai/platform/fs/durable-json';
import { join } from 'node:path';

export function updatePreference(directory: string) {
  const filePath = join(directory, 'desktop-preferences.json');
  const durable = createDurableJsonFile({ filePath, ...createNodeDurableJsonPorts({}),
    notices: { prefix: 'Studio preferences', lockTimeout: () => 'Studio preferences are busy.' } });
  const port = { filePath, key: 'automaticUpdates', file: {
    read: () => {
      const result = durable.read({});
      return result.state === 'ok' || result.state === 'missing' ? result : { state: 'unreadable' as const };
    },
    withLock: ({ critical }: { critical: () => void }) => durable.withLock({ critical }),
    writeAtomic: ({ value }: { value: unknown }) => durable.write({ value }),
  } };
  return {
    read: () => readPreferenceValue({ ...port, parse: ({ value }) => typeof value === 'boolean' ? value : undefined, fallback: true }),
    save: ({ enabled }: { enabled: boolean }) => writePreferenceValue({ ...port, value: enabled }),
  };
}
