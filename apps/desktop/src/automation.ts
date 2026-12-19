import { z } from 'zod';

const port = z.coerce.number().int().min(1024).max(65535).default(9222);
export function automationSwitches(required: { args: string[]; customPort?: string }) {
  if (required.args.includes('--disable-sanaa-automation')) return [];
  const custom = required.customPort?.trim() || undefined;
  if (!custom && !required.args.includes('--enable-sanaa-automation')) return [];
  const value = port.parse(custom);
  return [['remote-debugging-address', '127.0.0.1'], ['remote-debugging-port', String(value)]] as const;
}
