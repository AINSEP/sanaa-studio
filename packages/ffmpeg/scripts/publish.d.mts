export function publish(input: { source: string; config: string; root: string; target: string; exe?: string;
  pin: { version: string; sourceUrl: string; sourceSha256: string;
    libraries?: { name: string; version: string; license: string; sourceUrl: string; sourceSha256: string }[] } }): Promise<void>;
