import { describe, expect, it } from 'vitest';
import { carriesBodyWeight, guessMuscle } from '../../src/lib/exercises';
import { fmtNumber } from '../../src/lib/units';
import { fractional, indirectMuscles, setsPerMuscle, volume, volumeStatements, weeklySets, workingSets } from '../../src/lib/volume';
import type { CountedMuscle, Volume } from '../../src/lib/volume';
import { lift, log, NOW, over, workout } from './analysis-helpers';

// How many sets each muscle gets in a week, and what is said about it.

const bench = lift('Bench Press (Barbell)', 'chest');
const fly = lift('Chest Fly', 'chest');
const row = lift('Seated Row (Cable)', 'back');
const squat = lift('Squat (Barbell)', 'quads');
const all = [bench, fly, row, squat];
const of = (found: Volume, muscle: CountedMuscle) => found.muscles.find((item) => item.muscle === muscle)!;

describe('which muscles help in a lift', () => {
  it.each([
    ['Bench Press (Barbell)', 'chest', ['triceps', 'shoulders']],
    ['Chest Dip', 'chest', ['triceps', 'shoulders']],
    ['Chest Fly', 'chest', []],
    ['Overhead Press (Barbell)', 'shoulders', ['triceps']],
    ['Lateral Raise (Cable)', 'shoulders', []],
    ['Pull-Up', 'back', ['biceps']],
    ['Lat Pulldown (Cable)', 'back', ['biceps']],
    ['T Bar Row', 'back', ['biceps']],
    ['Rope Lat Pushdown', 'back', []],
    ['Deadlift (Barbell)', 'back', ['glutes', 'hamstrings']],
    ['Triceps Rope Pushdown (Cable)', 'triceps', []],
    ['Bench Press - Close Grip (Barbell)', 'triceps', ['chest', 'shoulders']],
    ['Bulgarian Split Squat', 'quads', ['glutes']],
    ['Leg Extension (Machine)', 'quads', []],
    ['Romanian Deadlift (Barbell)', 'hamstrings', ['glutes']],
    ['Lying Leg Curl (Machine)', 'hamstrings', []],
    ['Hip Thrust (Machine)', 'glutes', ['hamstrings']],
    ['Hammer Curl (Dumbbell)', 'biceps', ['forearms']],
    ['Thruster (Barbell)', 'fullBody', []],
  ] as const)('%s', (name, muscle, helpers) => {
    expect(indirectMuscles({ name, muscle })).toEqual(helpers);
  });
});

describe('what a lift not in the library is filed under', () => {
  it.each([
    ['Rope Lat Pushdown', 'back'], ['Triceps Pushdown (Cable)', 'triceps'], ['Staggered RDL', 'hamstrings'], ['Calf Raise on Leg Press', 'calves'],
    ['Leg Press', 'quads'], ['Dead Hang from Bar', 'forearms'], ['Easy Biking Outside', 'cardio'], ['Side Bend (Cable)', 'core'], ['Incline Curl (Dumbbell)', 'biceps'],
    ['Low Incline Press (Machine)', 'chest'], ['Bench Press - Close Grip (Barbell)', 'triceps'], ['Slow Step Down from Box', 'quads'],
  ] as const)('%s: %s', (name, muscle) => {
    expect(guessMuscle(name)).toBe(muscle);
  });
});

describe('lifts that carry body weight', () => {
  it.each(['Pull Up', 'Pull-Up (Weighted)', 'Chin Up', 'Push Up', 'Chest Dip', 'Triceps Dip', 'Pull Up (Assisted)', 'Hanging Leg Raise', 'Back Extension'])('%s does', (name) => {
    expect(carriesBodyWeight(name)).toBe(true);
  });
  it.each(['Seated Dip (Machine)', 'Back Extension (Machine)', 'Upright Row (Barbell)', 'Push Press', 'Lat Pulldown (Cable)', 'Calf Raise', 'Lateral Raise (Cable)'])('%s does not', (name) => {
    expect(carriesBodyWeight(name)).toBe(false);
  });
});

describe('counting', () => {
  it('takes ticked working sets of finished workouts', () => {
    const session = workout(1, { [bench.id]: { sets: 3, warmups: 2 } });
    session.entries[0].sets[4].isDone = false;
    const running = { ...workout(0, { [bench.id]: {} }), endedAt: null };
    expect(workingSets([session, running])).toHaveLength(2);
  });

  it('counts a set in full for the muscle it is meant for and half for those that help', () => {
    const totals = setsPerMuscle(workingSets([workout(1, { [bench.id]: { sets: 4 }, [fly.id]: { sets: 2 } })]), all);
    expect(totals.chest).toEqual({ direct: 6, indirect: 0 });
    expect(totals.triceps).toEqual({ direct: 0, indirect: 4 });
    expect(fractional(totals.triceps)).toBe(2);
    expect(fractional(totals.back)).toBe(0);
  });

  it('averages the last four weeks and sets them against the four before', () => {
    const workouts = [
      ...over(55, 29, 7, () => 0).map((_, index) => workout(55 - index * 7, { [bench.id]: { sets: 10 } })), // four, before
      ...over(27, 1, 7, (days) => workout(days, { [bench.id]: { sets: 5 } })), // four, lately
    ];
    const chest = of(volume(log(all, workouts), NOW), 'chest');
    expect(chest).toMatchObject({ direct: 5, indirect: 0, sets: 5, before: 10 });
  });

  it('has nothing to compare with while the log is young, and averages over the weeks there are', () => {
    const found = volume(log(all, [workout(14, { [bench.id]: { sets: 6 } }), workout(1, { [bench.id]: { sets: 6 } })]), NOW);
    expect(found.weeks).toBe(2);
    expect(of(found, 'chest')).toMatchObject({ sets: 6, before: null });
  });

  it('lists the lifts that belong to no muscle, with the one their name suggests', () => {
    const odd = lift('Rope Lat Pushdown', 'other');
    const thruster = lift('Thruster (Barbell)', 'fullBody');
    const cardio = lift('Running (Treadmill)', 'cardio');
    const found = volume(log([odd, thruster, cardio], [workout(2, { [odd.id]: { sets: 4 }, [thruster.id]: { sets: 2 }, [cardio.id]: { sets: 1 } })]), NOW);
    expect(found.unplaced.map(({ exercise, sets, suggestion }) => [exercise.name, sets, suggestion])).toEqual([['Rope Lat Pushdown', 4, 'back'], ['Thruster (Barbell)', 2, null]]);
    expect(found.muscles.every(({ sets }) => sets === 0)).toBe(true);
  });

  it('goes week by week for one muscle, this week last', () => {
    const weeks = weeklySets(log(all, [workout(0, { [bench.id]: { sets: 3 } }), workout(7, { [bench.id]: { sets: 4 } })]), 'triceps', NOW, 3);
    expect(weeks.map(({ value }) => value)).toEqual([0, 2, 1.5]);
  });
});

describe('what is said', () => {
  const weekly = (sets: Partial<Record<CountedMuscle, [number, number | null]>>, usual: [number, number | null] = [12, 12]): Volume => ({
    muscles: (['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core', 'forearms'] as const).map((muscle) => {
      const [now, before] = sets[muscle] ?? usual;
      return { muscle, direct: now, indirect: 0, sets: now, before };
    }),
    unplaced: [], workouts: 12, weeks: 4,
  });

  it('names the muscles with under five sets a week, and what keeping takes', () => {
    const [said] = volumeStatements(weekly({ quads: [4, 9], calves: [0, 0], core: [0, 0], forearms: [1, 1] }));
    expect(said).toMatchObject({ id: 'few', tone: 'watch', title: 'Little work for quads and calves', sources: ['schoenfeld2017', 'pelland2026', 'bickel2011'] });
    expect(said.text).toContain('quads: 4, down from 9; calves: none');
    expect(said.text).not.toContain('core'); // core and forearms work in nearly everything
    expect(said.text).toContain('keep what is there takes far less');
  });

  it('names those that fell back by a third and three sets, but not smaller steps', () => {
    const said = volumeStatements(weekly({ back: [8, 14], chest: [9, 11], biceps: [5, 7] }));
    expect(said.map(({ id }) => id)).toEqual(['fell']);
    expect(said[0].title).toBe('Fewer sets for back');
    expect(said[0].text).toContain('back: 14 → 8');
    expect(said[0].text).toContain('slower gains, not lost ones');
  });

  it('says so in one line when everything fell back', () => {
    expect(volumeStatements(weekly({}, [6, 12]))[0].title).toBe('Fewer sets all round');
  });

  it('has nothing to point at when every major muscle gets enough', () => {
    expect(volumeStatements(weekly({}))[0]).toMatchObject({ tone: 'ok', title: 'Ten sets a week or more for every major muscle' });
    expect(volumeStatements(weekly({ calves: [6, 6] }))[0]).toMatchObject({ tone: 'ok', title: 'Every major muscle gets five sets a week or more' });
    expect(volumeStatements(weekly({ calves: [6, 6] }))[0].text).toContain('8 of 9 get ten or more');
  });

  it('keeps quiet about a log that is empty or a few days old', () => {
    expect(volumeStatements(volume(log(all, []), NOW))[0]).toMatchObject({ tone: 'info', title: 'No lifting in the last four weeks' });
    expect(volumeStatements(volume(log(all, [workout(3, { [bench.id]: {} })]), NOW))[0]).toMatchObject({ tone: 'info', title: 'Too early to tell' });
  });

  it('writes halves the way the device writes numbers', () => {
    expect(volumeStatements(weekly({ calves: [2.5, 2.5] }))[0].text).toContain(`calves: ${fmtNumber(2.5)}.`);
  });
});
