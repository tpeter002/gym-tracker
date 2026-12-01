import { describe, expect, it } from 'vitest';
import { BEST_TITLES, newBests } from '../../src/lib/bests';
import { seedLibrary } from '../../src/lib/exercises';
import { emptyState } from '../../src/lib/types';
import type { AppState, Workout } from '../../src/lib/types';
import { toKg } from '../../src/lib/units';
import { addExercise, deleteWorkout, finishWorkout, setBothDumbbells, startEmpty } from '../../src/lib/workouts';

// Personal bests: which sets of a workout beat everything done before it.

const DAY = 86_400_000;
const START = new Date(2026, 10, 2, 18, 0).getTime();

type Sets = [weight: number | null, reps: number | null, options?: { warmup?: boolean; open?: boolean }][];

/** Starts a workout on day `day` with the given exercises; `finish: false` leaves it running. */
function workoutOn(state: AppState, day: number, lifts: Record<string, Sets>, finish = true): Workout {
  const id = startEmpty(state, START + day * DAY);
  const workout = state.workouts.find((candidate) => candidate.id === id)!;
  for (const [name, sets] of Object.entries(lifts)) {
    addExercise(state, id, state.exercises.find((exercise) => exercise.name === name)!.id);
    const entry = workout.entries.at(-1)!;
    entry.sets = sets.map(([weight, reps, options], index) =>
      ({ id: `d${day}-${entry.id}-${index}`, weight, reps, rpe: null, isWarmup: options?.warmup === true, isDone: options?.open !== true }));
  }
  if (finish) finishWorkout(state, id, START + day * DAY + 3_600_000);
  return workout;
}

function fresh(): AppState {
  const state = emptyState();
  seedLibrary(state);
  return state;
}

/** What `newBests` found, as [kind, weight, reps, stands] per set. */
const found = (state: AppState, workout: Workout) =>
  newBests(state.workouts, workout).map((best) => [best.kind, best.set.weight, best.set.reps, best.stands]);

const BENCH = 'Bench Press (Barbell)';

describe('a personal best', () => {
  it('is a set with a higher estimated one-rep max than any before', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8], [80, 7]] });
    const today = workoutOn(state, 2, { [BENCH]: [[82.5, 8], [82.5, 7], [80, 8]] });
    expect(found(state, today)).toEqual([['best', 82.5, 8, true]]);
    expect(newBests(state.workouts, today)[0]).toMatchObject({ exerciseName: BENCH, entryId: today.entries[0].id, exerciseId: today.entries[0].exerciseId });
  });

  it('is not the same set done again, nor a lesser one', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    expect(found(state, workoutOn(state, 2, { [BENCH]: [[80, 8], [77.5, 8], [80, 7]] }))).toEqual([]);
  });

  it('can be more reps at the same weight', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    expect(found(state, workoutOn(state, 2, { [BENCH]: [[80, 9]] }))).toEqual([['best', 80, 9, true]]);
  });

  it('is the heaviest weight when a heavy single does not beat the estimate', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] }); // estimated 101.3
    const today = workoutOn(state, 2, { [BENCH]: [[90, 1], [90, 1], [92.5, 1]] });
    expect(found(state, today)).toEqual([['heaviest', 90, 1, false], ['heaviest', 92.5, 1, true]]);
  });

  it('has nothing to beat the first time an exercise is done', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const today = workoutOn(state, 2, { 'Squat (Barbell)': [[100, 5], [110, 5]], [BENCH]: [[60, 5]] });
    expect(found(state, today)).toEqual([]);
  });

  it('has to beat the sets above it in the same workout, and only the last one stands', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const today = workoutOn(state, 2, { [BENCH]: [[82.5, 8], [85, 8], [85, 8], [87.5, 6]] });
    // 87.5 × 6 is an estimated 105, below 85 × 8's 107.7 — but it is the most weight yet.
    expect(found(state, today)).toEqual([['best', 82.5, 8, false], ['best', 85, 8, true], ['heaviest', 87.5, 6, true]]);
  });

  it('loses its standing as the heaviest to a later best set that is heavier still', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const today = workoutOn(state, 2, { [BENCH]: [[90, 1], [95, 5]] });
    expect(found(state, today)).toEqual([['heaviest', 90, 1, false], ['best', 95, 5, true]]);
  });

  it('never comes from a warm-up or a set that was not ticked, and they are nothing to beat either', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[100, 5, { warmup: true }], [80, 8]] });
    const today = workoutOn(state, 2, { [BENCH]: [[120, 5, { warmup: true }], [82.5, 8]] }, false);
    today.entries[0].sets.push({ id: 'open', weight: 200, reps: 5, rpe: null, isWarmup: false, isDone: false });
    expect(found(state, today)).toEqual([['best', 82.5, 8, true]]);
  });

  it('counts across two entries of the same exercise in one workout', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const today = workoutOn(state, 2, { [BENCH]: [[85, 8]] }, false);
    addExercise(state, today.id, today.entries[0].exerciseId!);
    today.entries[1].sets = [{ id: 'again', weight: 85, reps: 8, rpe: null, isWarmup: false, isDone: true }, { id: 'more', weight: 85, reps: 9, rpe: null, isWarmup: false, isDone: true }];
    expect(found(state, today)).toEqual([['best', 85, 8, false], ['best', 85, 9, true]]);
  });
});

describe('without weight', () => {
  it('the best is the most reps', () => {
    const state = fresh();
    workoutOn(state, 0, { 'Pull Up': [[null, 9], [null, 8]] });
    expect(found(state, workoutOn(state, 2, { 'Pull Up': [[null, 9], [null, 10], [null, 7]] }))).toEqual([['reps', null, 10, true]]);
  });

  it('weight added for the first time has nothing to beat, and is what the next has to beat', () => {
    const state = fresh();
    workoutOn(state, 0, { 'Pull Up': [[null, 9]] });
    expect(found(state, workoutOn(state, 2, { 'Pull Up': [[10, 5], [0, 12]] }))).toEqual([['reps', 0, 12, true]]);
    expect(found(state, workoutOn(state, 4, { 'Pull Up': [[10, 6], [null, 12]] }))).toEqual([['best', 10, 6, true]]);
  });
});

describe('what it is measured against', () => {
  it('is only what was done before that workout', () => {
    const state = fresh();
    const first = workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const second = workoutOn(state, 2, { [BENCH]: [[85, 8]] });
    const third = workoutOn(state, 4, { [BENCH]: [[82.5, 8]] });
    expect(found(state, first)).toEqual([]);
    expect(found(state, second)).toEqual([['best', 85, 8, true]]);
    expect(found(state, third)).toEqual([]);
    // With the middle one gone, the third was the step up.
    deleteWorkout(state, second.id);
    expect(found(state, third)).toEqual([['best', 82.5, 8, true]]);
  });

  it('for a workout in progress is every finished one, and never another still running', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const running = workoutOn(state, 2, { [BENCH]: [[82.5, 8]] }, false);
    expect(found(state, running)).toEqual([['best', 82.5, 8, true]]);
    // A backup might hold an unfinished workout from long ago: it proves nothing.
    state.workouts.unshift({ ...structuredClone(running), id: 'stale', startedAt: START - DAY, entries: running.entries.map((entry) => ({ ...entry, sets: entry.sets.map((set) => ({ ...set, weight: 200 })) })) });
    expect(found(state, running)).toEqual([['best', 82.5, 8, true]]);
  });

  it('counts one dumbbell, whichever way a session was typed in', () => {
    const state = fresh();
    const press = 'Overhead Press (Dumbbell)';
    workoutOn(state, 0, { [press]: [[24, 10]] });
    const pair = workoutOn(state, 2, { [press]: [[48, 10], [50, 10]] }, false);
    setBothDumbbells(state, pair.id, pair.entries[0].id, true);
    // 48 for the pair is the same 24 each; 50 for the pair is 25 each.
    expect(found(state, pair)).toEqual([['best', 50, 10, true]]);
  });

  it('is not fooled by a hair of rounding, as a weight converted between units can carry', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[toKg('lb', 205), 5]] });
    expect(found(state, workoutOn(state, 2, { [BENCH]: [[toKg('lb', 205) + 1e-9, 5]] }))).toEqual([]);
    // The smallest real step, half a pound a side, still counts.
    const more = toKg('lb', 206);
    expect(found(state, workoutOn(state, 4, { [BENCH]: [[more, 5]] }))).toEqual([['best', more, 5, true]]);
  });

  it('leaves out an exercise that has been deleted since', () => {
    const state = fresh();
    workoutOn(state, 0, { [BENCH]: [[80, 8]] });
    const today = workoutOn(state, 2, { [BENCH]: [[90, 8]] });
    today.entries[0].exerciseId = null;
    expect(found(state, today)).toEqual([]);
  });
});

describe('its names', () => {
  it('are there for every kind', () => {
    expect(BEST_TITLES).toEqual({ best: 'Best set', heaviest: 'Heaviest', reps: 'Most reps' });
  });
});
