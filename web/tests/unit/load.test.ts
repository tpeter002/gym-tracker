import { describe, expect, it } from 'vitest';
import { isCompound } from '../../src/lib/exercises';
import { LIBRARY } from '../../src/lib/library';
import { isHeavy, liftLoads, loadedSets, loadStatements, rests } from '../../src/lib/load';
import { ago, lift, log, NOW, over, workout } from './analysis-helpers';

// How heavy the sets are, and how long the rests between them.

const bench = lift('Bench Press (Barbell)', 'chest');
const curl = lift('Bicep Curl (Dumbbell)', 'biceps');
const dip = lift('Chest Dip', 'chest');
const say = (workouts: ReturnType<typeof workout>[], id: string) => loadStatements(log([bench, curl, dip], workouts), NOW).find((said) => said.id === id)!;

describe('a compound lift', () => {
  it.each([
    'Squat (Barbell)', 'Leg Press', 'Bench Press (Dumbbell)', 'Seated Row (Cable)', 'Pull-Up', 'Pullup', 'Lat Pulldown (Cable)', 'Chest Dip', 'Romanian Deadlift (Barbell)',
    'Hip Thrust (Machine)', 'Walking Lunge (Dumbbell)', 'Push Ups', 'Thruster (Barbell)', 'Kettlebell Swing', 'Step-Up',
  ])('is one like %s', (name) => expect(isCompound(name)).toBe(true));

  it.each([
    'Leg Extension (Machine)', 'Lying Leg Curl (Machine)', 'Bicep Curl (Barbell)', 'Triceps Pushdown (Cable)', 'Lateral Raise (Cable)', 'Calf Press (Leg Press)', 'Pallof Press (Cable)',
    'Straight Arm Pulldown (Cable)', 'Chest Fly (Machine)', 'Face Pull (Cable)', 'Crunch', 'Rowing', '',
  ])('is not one like %s', (name) => expect(isCompound(name)).toBe(false));

  it('is well under all and well over none of the library', () => {
    const share = LIBRARY.filter(({ name }) => isCompound(name)).length / LIBRARY.length;
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
  });
});

describe('heavy sets', () => {
  it('are measured against the max the log showed at the time', () => {
    // A single at 100 is a max of 100; later it is 120, and what was heavy then still is.
    const sets = loadedSets([workout(30, { [bench.id]: { sets: 1, weight: 100, reps: 1 } }), workout(20, { [bench.id]: { sets: 1, weight: 80, reps: 3 } }),
      workout(10, { [bench.id]: { sets: 1, weight: 120, reps: 1 } }), workout(5, { [bench.id]: { sets: 1, weight: 80, reps: 3 } })], bench);
    expect(sets.map(({ share }) => Math.round(share * 100))).toEqual([100, 80, 100, 67]);
    expect(sets.map(isHeavy)).toEqual([true, true, true, false]);
  });

  it('let go of a max from more than twelve weeks before', () => {
    const [, later] = loadedSets([workout(120, { [bench.id]: { sets: 1, weight: 150, reps: 1 } }), workout(5, { [bench.id]: { sets: 1, weight: 100, reps: 1 } })], bench);
    expect(later.share).toBe(1);
  });

  it('leave out warm-ups, sets without weight and lifts that carry body weight', () => {
    expect(loadedSets([workout(5, { [bench.id]: { warmups: 2, sets: 1 } })], bench)).toHaveLength(1);
    expect(loadedSets([workout(5, { [bench.id]: { weight: null } })], bench)).toEqual([]);
    expect(loadedSets([workout(5, { [dip.id]: { weight: 20 } })], dip)).toEqual([]);
  });

  it('are counted by lift over four weeks, for lifts done often enough', () => {
    const workouts = [workout(40, { [bench.id]: {} }), workout(6, { [bench.id]: { sets: 3 }, [curl.id]: { sets: 3 } }), workout(2, { [bench.id]: { sets: 2, weight: 60 } })];
    expect(liftLoads(log([bench, curl], workouts), NOW)).toEqual([{ exerciseId: bench.id, name: bench.name, sets: 5, heavy: 3 }]);
  });

  it('are said to matter for strength, while size goes by the sets of the muscle', () => {
    const said = say([workout(6, { [bench.id]: { sets: 3 } }), workout(2, { [bench.id]: { sets: 2, weight: 60 } })], 'heavy');
    expect(said).toMatchObject({ tone: 'info', title: '60% of sets are heavy', sources: ['currier2023', 'lopez2021'] });
    expect(said.text).toContain('3 of 5');
    expect(said.text).toContain('all the sets a muscle gets in a week, whichever lifts they come from');
    expect(say([workout(6, { [bench.id]: { sets: 1, reps: 1 } }), workout(2, { [bench.id]: { sets: 6, weight: 50 } })], 'heavy').title).toBe('14% of sets are heavy');
    expect(say([], 'heavy').title).toBe('No lift with weight often enough');
  });
});

describe('rests', () => {
  const session = (days: number, compound?: number, other?: number) => workout(days, { [bench.id]: { sets: 4, every: compound }, [curl.id]: { sets: 4, every: other } });

  it('are the usual time from tick to tick, compound lifts apart', () => {
    expect(rests([session(5, 290, 170), session(3, 310, 190), session(1, 320, 200)], NOW)).toEqual({ count: 18, compound: 310, other: 190 });
  });

  it('leave out sets ticked off in one go, long breaks, warm-ups, old workouts and those never timed', () => {
    expect(rests([session(5, 5, 1200), session(40, 300, 200), session(3)], NOW)).toEqual({ count: 0, compound: null, other: null });
    expect(rests([workout(3, { [bench.id]: { warmups: 3, sets: 1, every: 60 } })], NOW).count).toBe(0);
    const running = { ...session(0, 300, 200), endedAt: null };
    expect(rests([running], NOW).count).toBe(0);
  });

  it('are not judged before there are enough of them', () => {
    expect(say([session(3)], 'rests')).toMatchObject({ tone: 'info', title: 'Rests are timed from now on' });
    expect(say([workout(3, { [bench.id]: { sets: 4, every: 60 } })], 'rests').tone).toBe('info');
  });

  it('are short under two minutes on compound lifts, or under one on the others, and never too long', () => {
    expect(say([session(5, 100, 100), session(3, 100, 100)], 'rests')).toMatchObject({ tone: 'watch', title: 'Short rests on the big lifts', evidence: 'thin' });
    expect(say([session(5, 300, 50), session(3, 300, 50)], 'rests')).toMatchObject({ tone: 'watch', title: 'Rests of under a minute' });
    const long = say([session(5, 400, 240), session(3, 400, 240)], 'rests');
    expect(long).toMatchObject({ tone: 'ok', title: 'Rests are long enough' });
    expect(long.text).toContain('usually 6:40 on lifts that use many joints and 4:00 on the others');
    expect(long.text).toContain('could not settle it');
  });
});

it('nothing is said to be wrong with an empty log', () => {
  expect(loadStatements(log([], []), NOW).every(({ tone }) => tone === 'info')).toBe(true);
  expect(ago(0)).toBe(NOW);
  expect(over(2, 0, 1, (days) => days)).toEqual([2, 1, 0]);
});
