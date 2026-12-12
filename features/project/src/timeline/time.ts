import { compareTime, timeFraction, wholeFrames, zeroTime, Refusal, type RationalTime, type TimeFraction } from '@sanaa/contracts';

export { addTime as add, compareTime as compare } from '@sanaa/contracts';

export function rescale(time: RationalTime, rate: number) {
  return wholeFrames(timeFraction(time), rate);
}

export const min = (a: TimeFraction, b: TimeFraction) => compareTime(a, b) <= 0 ? a : b;
export const max = (a: TimeFraction, b: TimeFraction) => compareTime(a, b) >= 0 ? a : b;
export const positive = (time: TimeFraction) => compareTime(time, zeroTime) > 0;

export function projectPosition(time: RationalTime, rate: number) {
  if (time.value < 0) throw new Refusal('invalid_input', 'Choose a nonnegative timeline position.');
  return timeFraction(rescale(time, rate));
}
