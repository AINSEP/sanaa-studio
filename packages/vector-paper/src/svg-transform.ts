import { Refusal } from '@sanaa/contracts';

export type Matrix = [number, number, number, number, number, number];
export const identity: Matrix = [1, 0, 0, 1, 0, 0];
export const invalidSvg = () => new Refusal('invalid_input', 'The SVG is malformed, exceeds import limits, or contains invalid geometry.');

export function multiply([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix {
  return [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f];
}

export function numbers(raw: string) {
  const pattern = /[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:e[+-]?\d+)?/gi;
  const values = Array.from(raw.matchAll(pattern), match => Number(match[0]));
  if (/[^\s,]/.test(raw.replace(pattern, ''))) throw invalidSvg();
  if (values.some(value => !Number.isFinite(value) || Math.abs(value) > 1_000_000)) throw invalidSvg();
  return values;
}

export function scalar(raw: string | undefined, fallback = 0) {
  if (raw === undefined) return fallback;
  const values = numbers(raw.trim().replace(/px$/, ''));
  if (values.length !== 1) throw invalidSvg();
  return values[0]!;
}

function operation(name: string, values: number[]): Matrix {
  const [x = 0, y = 0, z = 0] = values;
  const arities: Record<string, number[]> = { matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3] };
  if (!arities[name]?.includes(values.length)) throw invalidSvg();
  switch (name) {
    case 'matrix': return values as Matrix;
    case 'translate': return [1, 0, 0, 1, x, y];
    case 'scale': return [x, 0, 0, values[1] ?? x, 0, 0];
    default: return rotation({ angle: x, x: y, y: z });
  }
}

function rotation({ angle, x, y }: { angle: number; x: number; y: number }): Matrix {
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return [cos, sin, -sin, cos, x - cos*x + sin*y, y - sin*x - cos*y];
}

export function readTransform(raw = '') {
  let result = identity;
  const rest = raw.replace(/([a-z]+)\s*\(([^()]*)\)/gi, (_, name: string, args: string) => {
    result = multiply(result, operation(name, numbers(args)));
    return '';
  });
  if (/[^\s,]/.test(rest) || result.some(value => !Number.isFinite(value))) throw invalidSvg();
  return result;
}
