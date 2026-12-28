import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/lib/exercises';
import { SHORT_LIFTS_MOST, SHORT_SETS, shortWorkout, startShort } from '../../src/lib/short';
import { emptyState } from '../../src/lib/types';
import type { Workout } from '../../src/lib/types';
import { lift, log, NOW, workout } from './analysis-helpers';

// The short workout for a busy week: the fewest of one's own lifts that cover what has been trained.

const lifts = {
  bench: lift('Bench Press (Barbell)', 'chest'),
  fly: lift('Chest Fly (Machine)', 'chest'),
  press: lift('Overhead Press (Barbell)', 'shoulders'),
  raise: lift('Lateral Raise (Cable)', 'shoulders'),
  row: lift('Bent Over Row (Barbell)', 'back'),
  curl: lift('Bicep Curl (Dumbbell)', 'biceps'),
  pushdown: lift('Triceps Pushdown (Cable)', 'triceps'),
  squat: lift('Squat (Barbell)', 'quads'),
  extension: lift('Leg Extension (Machine)', 'quads'),
  rdl: lift('Romanian Deadlift (Barbell)', 'hamstrings'),
  calf: lift('Standing Calf Raise (Machine)', 'calves'),
  crunch: lift('Cable Crunch', 'core'),
};
const all = Object.values(lifts);
const session = (days: number, ...done: (keyof typeof lifts)[]): Workout => workout(days, Object.fromEntries(done.map((name) => [lifts[name].id, {}])));
const twice = (...done: (keyof typeof lifts)[]) => [session(10, ...done), session(3, ...done)];
const names = (workouts: Workout[]) => shortWorkout(log(all, workouts), NOW).map(({ name }) => name);

describe('a short workout', () => {
  it('covers every muscle that is trained with as few lifts as it takes, compound ones first', () => {
    const chosen = names(twice(...(Object.keys(lifts) as (keyof typeof lifts)[])));
    expect(chosen).toHaveLength(SHORT_LIFTS_MOST);
    expect(new Set(chosen)).toEqual(new Set([lifts.bench, lifts.press, lifts.row, lifts.squat, lifts.rdl, lifts.calf].map(({ name }) => name)));
    expect(chosen[0]).toBe(lifts.bench.name); // it adds the most: the chest, and half of the triceps and the shoulders
  });

  it('gives no lift to a muscle the others cover half, nor to the core', () => {
    const chosen = names(twice('bench', 'row', 'curl', 'squat', 'crunch'));
    expect(new Set(chosen)).toEqual(new Set([lifts.bench.name, lifts.row.name, lifts.squat.name]));
  });

  it('takes the lift done more often when two would do', () => {
    const quads = (extra: Workout[]) => names([...twice('bench', 'row', 'squat', 'extension'), ...extra]);
    expect(quads([])).toContain(lifts.squat.name); // as often: the compound one
    expect(quads([session(5, 'extension')])).toContain(lifts.extension.name);
    const flat = lift('Bench Press (Dumbbell)', 'chest');
    const often = [session(9, 'bench', 'row', 'squat'), session(2, 'bench', 'row', 'squat'), ...[8, 6, 4].map((days) => workout(days, { [flat.id]: {} }))];
    expect(shortWorkout(log([...all, flat], often), NOW).map(({ name }) => name)).toContain(flat.name);
  });

  it('knows only what was done twice in eight weeks, and is no use with fewer than three lifts', () => {
    expect(names([session(3, 'bench', 'row', 'squat')])).toEqual([]);
    expect(names([session(100, 'bench', 'row', 'squat'), session(90, 'bench', 'row', 'squat')])).toEqual([]);
    expect(names(twice('bench', 'row'))).toEqual([]);
    expect(shortWorkout(emptyState(), NOW)).toEqual([]);
  });

  it('starts with two empty sets of each, dumbbells counted as last time', () => {
    const state = emptyState();
    seedLibrary(state);
    const own = (name: string) => state.exercises.find((exercise) => exercise.name === name)!;
    const flat = own('Bench Press (Dumbbell)');
    const done = Object.fromEntries([flat, own('Bent Over Row (Barbell)'), own('Squat (Barbell)')].map(({ id }) => [id, { sets: 5 }]));
    state.workouts = [workout(10, done), workout(3, done)];
    state.workouts[1].entries[0].bothDumbbells = true;
    const id = startShort(state, NOW);
    const started = state.workouts.find((candidate) => candidate.id === id)!;
    expect(started).toMatchObject({ name: 'Short Workout', startedAt: NOW, endedAt: null });
    expect(started.entries).toHaveLength(3);
    for (const entry of started.entries) {
      expect(entry.sets).toHaveLength(SHORT_SETS);
      expect(entry.sets.every((set) => !set.isDone && set.weight === null && !set.isWarmup)).toBe(true);
    }
    expect(started.entries.find((entry) => entry.exerciseId === flat.id)!.bothDumbbells).toBe(true);
  });

  it('starts nothing when there is nothing to choose from', () => {
    const state = emptyState();
    expect(startShort(state, NOW)).toBeNull();
    expect(state.workouts).toEqual([]);
  });
});
