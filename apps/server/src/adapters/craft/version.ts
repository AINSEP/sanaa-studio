import { Refusal } from '@sanaa/contracts';

/** An engine reports its executable name and version on the first line. */
export function parseEngineVersion(text: string) {
  const line = text.split('\n', 1)[0]?.trim() ?? '';
  const match = /^([A-Za-z][\w-]*) (\d+\.\d+\.\d+(?:[-+][\w.-]+)?)$/.exec(line);
  if (!match?.[1] || !match[2]) {
    throw new Refusal('unavailable', 'The engine did not report its version as "name version", so Sanaa did not install it.');
  }
  return { name: match[1], version: match[2] };
}

/** Normalize an existing release's build suffix before applying the shared version grammar. */
export function releaseVersionOutput(text: string, style?: 'build-suffix') {
  if (style !== 'build-suffix') return text;
  return /^([A-Za-z][\w-]* \d+\.\d+\.\d+)(?:\s|$)/.exec(text)?.[1] ?? '';
}
