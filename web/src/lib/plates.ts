import { signal } from './signal';
import type { WeightUnit } from './types';

// Which plates go on a barbell for a given weight. Bars and plates are the
// common ones of each unit; a gym with other plates has to do its own sums.

/** Bar weights on offer, the usual one first. */
export const BARS: Record<WeightUnit, readonly number[]> = { kg: [20, 15, 10], lb: [45, 35, 15] };

/** Plate weights, heaviest first. */
export const PLATES: Record<WeightUnit, readonly number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
};

/**
 * The bar last chosen in each unit. Kept for as long as the app is open: most
 * people lift with one bar, and those who don't change it per exercise anyway.
 */
export const chosenBar = signal<Record<WeightUnit, number>>({ kg: BARS.kg[0], lb: BARS.lb[0] });

export interface Loading {
  /** The plates for one end of the bar, heaviest first. */
  perSide: number[];
  /** What the bar weighs loaded that way. */
  total: number;
  /** How much of the weight asked for is left over; 0 when it can be loaded exactly. */
  short: number;
}

/**
 * The plates for each end of a `bar` that is to weigh `target` in all, taking
 * the heaviest plate that still fits each time, as it is done at the rack.
 * Null for a weight below the bar's own. All three weights are in `unit`.
 */
export function loadBar(target: number, bar: number, unit: WeightUnit): Loading | null {
  // In hundredths, as whole numbers: 0.1 + 0.2 is not 0.3, and a weight typed
  // in pounds comes back from kilograms as 134.99999….
  const hundredths = (value: number) => Math.round(value * 100);
  if (!Number.isFinite(target) || hundredths(target) < hundredths(bar)) return null;
  let left = Math.floor((hundredths(target) - hundredths(bar)) / 2);
  const perSide: number[] = [];
  for (const plate of PLATES[unit]) {
    while (left >= hundredths(plate)) {
      perSide.push(plate);
      left -= hundredths(plate);
    }
  }
  const loaded = hundredths(bar) + 2 * perSide.reduce((sum, plate) => sum + hundredths(plate), 0);
  return { perSide, total: loaded / 100, short: (hundredths(target) - loaded) / 100 };
}

/** "25 + 10 + 2.5", the way a loading is said aloud. */
export const platesText = (perSide: readonly number[], format: (value: number) => string) => perSide.map(format).join(' + ');
