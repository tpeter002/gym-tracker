// The small statistics behind the Analysis pages.

/** A number between two bounds; null for anything else. */
export const within = (value: unknown, low: number, high: number): number | null =>
  (typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high ? value : null);

export const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

export const mean = (values: readonly number[]) => sum(values) / values.length;

export function deviation(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const centre = mean(values);
  return Math.sqrt(sum(values.map((value) => (value - centre) ** 2)) / (values.length - 1));
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The straight line that fits the points best: how much `y` changes for one of `x`. Null when all share one `x`. */
export function slope(points: readonly { x: number; y: number }[]): number | null {
  const [x, y] = [mean(points.map((point) => point.x)), mean(points.map((point) => point.y))];
  const spread = sum(points.map((point) => (point.x - x) ** 2));
  return spread > 0 ? sum(points.map((point) => (point.x - x) * (point.y - y))) / spread : null;
}

/** A comparison of one's own days needs this many on each side (single-case standards ask for five). */
export const MIN_PER_SIDE = 5;

// Student's t for a two-sided 95% interval, by degrees of freedom 1…30.
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
const t95 = (freedom: number) => (freedom <= 30 ? T95[Math.max(1, Math.floor(freedom)) - 1] : freedom <= 60 ? 2.021 : 1.98);

export interface Comparison {
  first: { count: number; mean: number };
  second: { count: number; mean: number };
  /** The first side's mean minus the second's. */
  difference: number;
  /** Half the width of the 95% interval around that difference. */
  margin: number;
  /** Whether the interval leaves zero out: more of a difference than chance alone produces. */
  clear: boolean;
}

/** Two sets of one person's days against each other (Welch's interval); null when either side is too small to say anything. */
export function compare(first: readonly number[], second: readonly number[]): Comparison | null {
  if (first.length < MIN_PER_SIDE || second.length < MIN_PER_SIDE) return null;
  const [a, b] = [deviation(first) ** 2 / first.length, deviation(second) ** 2 / second.length];
  const difference = mean(first) - mean(second);
  const error = Math.sqrt(a + b);
  const freedom = error > 0 ? (a + b) ** 2 / (a ** 2 / (first.length - 1) + b ** 2 / (second.length - 1)) : first.length + second.length - 2;
  const margin = t95(freedom) * error;
  return {
    first: { count: first.length, mean: mean(first) },
    second: { count: second.length, mean: mean(second) },
    difference,
    margin,
    clear: Math.abs(difference) > margin + 1e-12,
  };
}
