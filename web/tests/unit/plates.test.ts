import { describe, expect, it } from 'vitest';
import { BARS, loadBar, PLATES, platesText } from '../../src/lib/plates';
import type { SetEntry } from '../../src/lib/types';
import { fromKg, toKg } from '../../src/lib/units';
import { nextWeight } from '../../src/lib/workouts';

// The plate calculator: which plates go on each end of the bar.

describe('loading a bar', () => {
  it('takes the heaviest plate that still fits, each time', () => {
    expect(loadBar(100, 20, 'kg')).toEqual({ perSide: [25, 15], total: 100, short: 0 });
    expect(loadBar(140, 20, 'kg')).toEqual({ perSide: [25, 25, 10], total: 140, short: 0 });
    expect(loadBar(62.5, 20, 'kg')).toEqual({ perSide: [20, 1.25], total: 62.5, short: 0 });
    expect(loadBar(87.5, 20, 'kg')!.perSide).toEqual([25, 5, 2.5, 1.25]);
  });

  it('is the empty bar at the bar\'s own weight, and nothing below it', () => {
    expect(loadBar(20, 20, 'kg')).toEqual({ perSide: [], total: 20, short: 0 });
    expect(loadBar(19.5, 20, 'kg')).toBeNull();
    expect(loadBar(0, 20, 'kg')).toBeNull();
    expect(loadBar(Number.NaN, 20, 'kg')).toBeNull();
  });

  it('says what is left over when the plates can\'t make the weight', () => {
    expect(loadBar(81, 20, 'kg')).toEqual({ perSide: [25, 5], total: 80, short: 1 });
    expect(loadBar(21, 20, 'kg')).toEqual({ perSide: [], total: 20, short: 1 });
    // The smallest step is two of the smallest plate.
    expect(loadBar(22.5, 20, 'kg')).toEqual({ perSide: [1.25], total: 22.5, short: 0 });
  });

  it('follows the bar chosen', () => {
    expect(loadBar(100, 15, 'kg')!.perSide).toEqual([25, 15, 2.5]);
    expect(loadBar(100, 10, 'kg')!.perSide).toEqual([25, 20]);
  });

  it('loads pounds with pound plates', () => {
    expect(loadBar(135, 45, 'lb')).toEqual({ perSide: [45], total: 135, short: 0 });
    expect(loadBar(225, 45, 'lb')!.perSide).toEqual([45, 45]);
    expect(loadBar(185, 45, 'lb')!.perSide).toEqual([45, 25]);
    expect(loadBar(137, 45, 'lb')).toEqual({ perSide: [45], total: 135, short: 2 });
  });

  it('is not thrown by a weight that went through kilograms and back', () => {
    const typed = fromKg('lb', toKg('lb', 205)); // 205.00000000000003
    expect(typed).not.toBe(205);
    expect(loadBar(typed, 45, 'lb')).toEqual({ perSide: [45, 35], total: 205, short: 0 });
    expect(loadBar(134.99999999999997, 45, 'lb')).toEqual({ perSide: [45], total: 135, short: 0 });
    // Nor by sums that binary fractions get wrong: 20 + 2 × (1.25 + 2.5 + 5) = 37.5.
    expect(loadBar(37.5, 20, 'kg')).toEqual({ perSide: [5, 2.5, 1.25], total: 37.5, short: 0 });
  });

  it('offers the usual bar first and lists plates heaviest first', () => {
    expect(BARS.kg[0]).toBe(20);
    expect(BARS.lb[0]).toBe(45);
    for (const unit of ['kg', 'lb'] as const) {
      expect([...PLATES[unit]].sort((a, b) => b - a)).toEqual(PLATES[unit]);
    }
  });

  it('is said as a sum', () => {
    expect(platesText([25, 10, 2.5], String)).toBe('25 + 10 + 2.5');
    expect(platesText([], String)).toBe('');
  });
});

describe('the weight that is up next', () => {
  const set = (weight: number | null, isDone = false): SetEntry =>
    ({ id: `${weight}-${isDone}`, weight, reps: 5, rpe: null, isWarmup: false, isDone });

  it('is what is typed into the first unticked row', () => {
    expect(nextWeight([set(60, true), set(80), set(90)], [])).toBe(80);
  });

  it('is what that row did last time when nothing is typed yet', () => {
    expect(nextWeight([set(60, true), set(null), set(null)], [set(55), set(75), set(77.5)])).toBe(75);
  });

  it('is the last weight ticked off when there is neither, or no row left', () => {
    expect(nextWeight([set(60, true), set(70, true), set(null)], [])).toBe(70);
    expect(nextWeight([set(60, true), set(70, true)], [set(40), set(40)])).toBe(70);
  });

  it('is unknown for an entry with no weights anywhere', () => {
    expect(nextWeight([set(null), set(null)], [])).toBeNull();
    expect(nextWeight([], [])).toBeNull();
  });
});
