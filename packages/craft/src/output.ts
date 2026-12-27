import { studioLimits } from '@sanaa/contracts';
import { Refusal } from '@sanaa/contracts';
import { hiddenInValues } from './hygiene.js';
import type { CraftStep } from './ports.js';

/** The most UTF-8 bytes kept from one step's text, and from all steps together. */
export const outputLimits = { stepBytes: studioLimits.craftStepOutputBytes, totalBytes: studioLimits.craftOutputBytes } as const;

/** The characters the parameter check refuses, removed from every match instead. */
const hidden = new RegExp(hiddenInValues.source, 'gu');

/**
 * What each step returned, made safe to hand an agent as data: hidden and control characters are removed, each step
 * keeps at most 40 KB and all steps together at most 160 KB, and a cut text ends with `…[cut]`. The adapter has already
 * redacted the job's own paths. The text can come from the image, so callers must present it as untrusted data.
 */
export function engineOutput(steps: readonly CraftStep[], texts: readonly string[], budgets: { stepBytes: number; totalBytes: number } = outputLimits) {
  let left = budgets.totalBytes;
  return steps.map((step, index) => {
    const text = cut((texts[index] ?? '').replace(hidden, ''), Math.min(budgets.stepBytes, left));
    left = Math.max(0, left - new TextEncoder().encode(text).length);
    return { command: step.command, text };
  });
}

/** Keep at most `limit` UTF-8 bytes, never splitting a character; the marker counts toward the limit. */
function cut(text: string, limit: number) {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length <= limit) return text;
  const marker = '…[cut]';
  const room = Math.max(0, limit - encoder.encode(marker).length);
  let kept = '';
  let used = 0;
  for (const character of text) {
    const size = encoder.encode(character).length;
    if (used + size > room) break;
    kept += character;
    used += size;
  }
  return limit >= encoder.encode(marker).length ? kept + marker : '';
}

/** A successful transport can still carry an engine's refusal as plain text. */
export function engineJson<T = unknown>(text: string, schema?: { safeParse(value: unknown): { success: true; data: T } | { success: false } }): T {
  const message = () => new Refusal('invalid_input', cut(text.trim(), 600) || 'The engine did not return the expected data.');
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { throw message(); }
  if (!schema) return value as T;
  const checked = schema.safeParse(value);
  if (!checked.success) throw message();
  return checked.data;
}


export function inspectionResult(text: string): { text: string } {
  const [item] = engineOutput([{ command: 'inspect', params: {} }], [text], { stepBytes: 160 * 1024, totalBytes: 160 * 1024 });
  return { text: item?.text ?? '' };
}
