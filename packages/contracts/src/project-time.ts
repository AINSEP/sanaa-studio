import { Refusal } from './tools.js';
import type { ProjectDocument, ProjectItem, RationalTime } from './project.js';

export type TimeFraction = { numerator: bigint; denominator: bigint };

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}

function fraction(numerator: bigint, denominator: bigint): TimeFraction {
  const divisor = gcd(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

// OTIO supplies decimal numbers, including fractional rates. Use their decimal
// representation directly so rescaling and accumulating never divide floats.
function decimal(value: number): TimeFraction {
  const [digits = '0', exponent = '0'] = value.toString().split('e');
  const places = (digits.split('.')[1]?.length ?? 0) - Number(exponent);
  const magnitude = BigInt(digits.replace('.', ''));
  return fraction(magnitude * 10n ** BigInt(Math.max(0, -places)), 10n ** BigInt(Math.max(0, places)));
}

export const zeroTime = fraction(0n, 1n);
export const projectFrameRate = (document: ProjectDocument) => document.globalStart?.rate ?? 30;

export function timeFraction({ value, rate }: RationalTime): TimeFraction {
  const a = decimal(value);
  const b = decimal(rate);
  return fraction(a.numerator * b.denominator, a.denominator * b.numerator);
}

export function addTime(a: TimeFraction, b: TimeFraction): TimeFraction {
  return fraction(a.numerator * b.denominator + b.numerator * a.denominator, a.denominator * b.denominator);
}

export function subtractTime(a: TimeFraction, b: TimeFraction): TimeFraction {
  return addTime(a, { ...b, numerator: -b.numerator });
}

export function compareTime(a: TimeFraction, b: TimeFraction) {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  return difference > 0n ? 1 : difference < 0n ? -1 : 0;
}

function atRate(time: TimeFraction, rate: number) {
  const unit = decimal(rate);
  return fraction(time.numerator * unit.numerator, time.denominator * unit.denominator);
}

export function frameValue(time: TimeFraction, rate: number) {
  const { numerator, denominator } = atRate(time, rate);
  // Split off the integer before converting, including for unusual imported
  // decimals whose reduced numerator and denominator exceed Number.MAX_VALUE.
  return Number(numerator / denominator) + Number(numerator % denominator * 10n ** 17n / denominator) / 1e17;
}

export function framesAtOrBefore(time: TimeFraction, rate: number) {
  const { numerator, denominator } = atRate(time, rate);
  const floor = numerator < 0n ? (numerator - denominator + 1n) / denominator : numerator / denominator;
  return Number(floor);
}

export function wholeFrames(time: TimeFraction, rate: number): RationalTime {
  const { numerator, denominator } = atRate(time, rate);
  const magnitude = numerator < 0n ? -numerator : numerator;
  const nearest = (2n * magnitude + denominator) / (2n * denominator);
  const difference = magnitude - nearest * denominator;
  const distance = difference < 0n ? -difference : difference;
  if (distance * 1_000_000n > denominator || nearest > 1_000_000_000_000n) {
    throw new Refusal('invalid_input', 'This edit needs a whole frame at the project frame rate.');
  }
  return { value: Number(numerator < 0n ? -nearest : nearest), rate };
}

export function trackTimes(items: readonly ProjectItem[]): { item: ProjectItem; start: TimeFraction; end: TimeFraction }[] {
  let end = zeroTime;
  return items.map(item => {
    const start = end;
    end = addTime(start, timeFraction(item.range.duration));
    return { item, start, end };
  });
}
