export function publish(input: { source: string; config: string; root: string; target: string;
  pin: { version: string; sourceUrl: string; sourceSha256: string } }): Promise<void>;
