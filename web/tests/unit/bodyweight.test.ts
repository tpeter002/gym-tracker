import { describe, expect, it } from 'vitest';
import { strengthTrend, weightStatements, weightTrend } from '../../src/lib/bodyweight';
import type { BodyWeight, Workout } from '../../src/lib/types';
import { fmtNumber } from '../../src/lib/units';
import { ago, lift, NOW, over, workout } from './analysis-helpers';

// How fast body weight moves, and strength beside it.

/** A weigh-in every four days over four weeks, moving by `rate` (a share) a week, with a day's wobble. */
const weighIns = (rate: number): BodyWeight[] =>
  over(28, 0, 4, (days, index) => ({ id: `b${index}`, date: ago(days), kg: 80 * (1 - rate * (days / 7)) + (index % 2 ? 0.02 : -0.02) }));

const names = ['Bench Press (Barbell)', 'Squat (Barbell)', 'Seated Row (Cable)'];
/** The three lifts twice in each stretch, the later ones with `change` more weight. */
const lifting = (change: number): Workout[] => [40, 35, 12, 5].map((days) =>
  workout(days, Object.fromEntries(names.map((name) => [lift(name, 'chest').id, { weight: days > 28 ? 100 : 100 * (1 + change) }]))));

const say = (rate: number | null, change: number | null) =>
  weightStatements({ bodyWeights: rate === null ? [] : weighIns(rate), workouts: change === null ? [] : lifting(change) }, NOW);
const the = (said: ReturnType<typeof say>, id: string) => said.find((statement) => statement.id === id);

describe('the pace of body weight', () => {
  it('is the slope over the weigh-ins, as a share a week', () => {
    expect(weightTrend(weighIns(-0.006), NOW)!.rate).toBeCloseTo(-0.006, 3);
  });

  it('takes four weigh-ins over two weeks', () => {
    expect(weightTrend(weighIns(0).slice(-3), NOW)).toBeNull();
    expect(weightTrend(over(3, 0, 1, (days, index) => ({ id: String(index), date: ago(days), kg: 80 })), NOW)).toBeNull();
    expect(the(say(null, null), 'weight')).toMatchObject({ tone: 'info', title: 'More weigh-ins are needed' });
    expect(the(say(null, null), 'weight')!.text).toContain('there are 0');
  });

  it.each([
    [-0.015, 'watch', `Losing ${fmtNumber(1.5)}% a week, which is fast`],
    [-0.005, 'ok', `Losing ${fmtNumber(0.5)}% a week`],
    [0, 'ok', 'Body weight is steady'],
    [0.003, 'ok', `Gaining ${fmtNumber(0.3)}% a week`],
    [0.01, 'watch', 'Gaining 1% a week, which is fast'],
  ])('%d a week is %s: %s', (rate, tone, title) => {
    expect(the(say(rate, null), 'weight')).toMatchObject({ tone, title });
  });
});

describe('strength beside it', () => {
  it('is the middle change of the lifts done in both stretches', () => {
    expect(strengthTrend(lifting(0.04), NOW)).toEqual({ change: expect.closeTo(0.04, 6) as number, lifts: 3, up: 3 });
    expect(strengthTrend(lifting(0.04).slice(1), NOW)).toBeNull(); // once before is too little
  });

  it.each([
    [0.04, 'ok', 'Your lifts are up 4%'], [0.005, 'ok', 'Your lifts are level'], [-0.03, 'watch', 'Your lifts are down 3%'],
  ])('%d is %s: %s', (change, tone, title) => {
    expect(the(say(0, change), 'strength')).toMatchObject({ tone, title });
  });

  it('leaves out lifts that carry body weight, whose added weight is not what was lifted', () => {
    const dips = [40, 35, 12, 5].map((days) => workout(days, { 'Chest Dip': { weight: days > 28 ? 20 : 40 } }));
    expect(strengthTrend([...lifting(0.04), ...dips], NOW)).toMatchObject({ change: expect.closeTo(0.04, 6) as number, lifts: 3 });
    expect(the(say(0, 0.04), 'strength')!.text).toContain('3 of the 3 lifts');
  });

  it('is read together with the weight: losing it did not cost strength in the trials', () => {
    expect(the(say(-0.005, -0.03), 'strength')!.text).toContain('Losing weight by itself did not cost strength in the trials');
    expect(the(say(-0.005, 0.02), 'strength')!.text).toContain('holding or gaining strength at once');
    expect(the(say(null, -0.03), 'strength')!.text).toContain('Sleep, weekly sets and time off');
  });

  it('comes first when it is what is worth a look', () => {
    expect(say(0, -0.03).map(({ id }) => id)).toEqual(['strength', 'weight']);
  });
});
