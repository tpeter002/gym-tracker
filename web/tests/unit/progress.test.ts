import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/lib/exercises';
import { STALL_MIN_DAYS, STALL_SESSIONS, STALL_WITHIN_DAYS, stalled } from '../../src/lib/progress';
import { emptyState } from '../../src/lib/types';
import type { AppState } from '../../src/lib/types';
import { addExercise, finishWorkout, setBothDumbbells, startEmpty } from '../../src/lib/workouts';

// Noticing that an exercise has stopped going up.

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 1, 18, 0).getTime();
const BENCH = 'Bench Press (Barbell)';

type Sets = [weight: number | null, reps: number, warmup?: boolean][];

function fresh(): AppState {
  const state = emptyState();
  seedLibrary(state);
  return state;
}

const idOf = (state: AppState, name: string) => state.exercises.find((exercise) => exercise.name === name)!.id;

/** A finished session of one exercise, `daysAgo` before NOW. Returns the workout's id. */
function session(state: AppState, daysAgo: number, name: string, sets: Sets, both = false): string {
  const id = startEmpty(state, NOW - daysAgo * DAY);
  addExercise(state, id, idOf(state, name));
  const entry = state.workouts.find((workout) => workout.id === id)!.entries[0];
  entry.sets = sets.map(([weight, reps, warmup], index) => ({ id: `${id}-${index}`, weight, reps, rpe: null, isWarmup: warmup === true, isDone: true }));
  if (both) setBothDumbbells(state, id, entry.id, true);
  finishWorkout(state, id, NOW - daysAgo * DAY + 3_600_000);
  return id;
}

/** One session a week, oldest first: `weeks[0]` is the oldest, the last one was a week ago. */
function weekly(state: AppState, name: string, weeks: Sets[]): void {
  weeks.forEach((sets, index) => session(state, (weeks.length - index) * 7, name, sets));
}

const flat: Sets = [[80, 8], [80, 7]];

describe('standing still', () => {
  it('is six sessions in a row without a better set', () => {
    expect([STALL_SESSIONS, STALL_MIN_DAYS, STALL_WITHIN_DAYS]).toEqual([6, 28, 84]);
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, flat, flat, flat]);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toEqual({ sessions: 6, since: NOW - 49 * DAY });
  });

  it('needs a session before those six to have measured them against', () => {
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, flat, flat]);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toBeNull();
  });

  it('counts back to the last step up, however long ago', () => {
    const state = fresh();
    weekly(state, BENCH, [flat, [[82.5, 8]], flat, flat, flat, flat, flat, flat, flat, flat]);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toEqual({ sessions: 8, since: NOW - 63 * DAY });
  });

  it('is not said of an exercise never done, or of one done a few times', () => {
    const state = fresh();
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toBeNull();
    weekly(state, BENCH, [flat, flat, flat]);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toBeNull();
    expect(stalled(state.workouts, 'no-such-exercise', NOW)).toBeNull();
  });
});

describe('a step up within the last six sessions ends it', () => {
  const after = (step: Sets) => {
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, step, flat, flat]);
    return stalled(state.workouts, idOf(state, BENCH), NOW);
  };

  it('more weight for the same reps', () => expect(after([[82.5, 8]])).toBeNull());
  it('more reps at the same weight', () => expect(after([[80, 9]])).toBeNull());
  it('a heavier single that promises less than the usual set', () => expect(after([[90, 1]])).toBeNull());
  it('more reps than ever at a lighter weight used before', () => {
    const state = fresh();
    const light: Sets = [[80, 8], [60, 15]];
    // Past twelve reps the one-rep-max estimate stops counting them; the reps themselves still do.
    weekly(state, BENCH, [light, light, light, light, [[80, 8], [60, 17]], light, light]);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toBeNull();
  });

  it('but not a weight never used before that is no better than what stands', () => {
    expect(after([[70, 9]])).toEqual({ sessions: 6, since: NOW - 49 * DAY });
  });

  it('nor a warm-up, nor a set that was not ticked', () => {
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, [[120, 5, true], [80, 8]], flat, flat]);
    const latest = state.workouts.at(-1)!;
    latest.entries[0].sets.push({ id: 'open', weight: 200, reps: 5, rpe: null, isWarmup: false, isDone: false });
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toEqual({ sessions: 6, since: NOW - 49 * DAY });
  });

  it('nor a workout still in progress', () => {
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, flat, flat, flat]);
    const id = startEmpty(state, NOW);
    addExercise(state, id, idOf(state, BENCH));
    Object.assign(state.workouts.at(-1)!.entries[0].sets[0], { weight: 100, reps: 8, isDone: true });
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).not.toBeNull();
  });
});

describe('irregular training is not a standstill', () => {
  it('six sessions bunched into less than four weeks say too little', () => {
    const state = fresh();
    [30, 20, 16, 12, 9, 6, 3].forEach((daysAgo) => session(state, daysAgo, BENCH, flat)); // those without a step span 17 days
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toBeNull();
    session(state, 0, BENCH, flat);
    session(state, -17, BENCH, flat); // seventeen days on: the latest six now reach back 29 days
    expect(stalled(state.workouts, idOf(state, BENCH), NOW + 17 * DAY)).toEqual({ sessions: 8, since: NOW - 30 * DAY });
  });

  it('a lift done twice a week stands still after four weeks as well, though six sessions of it never span that long', () => {
    const state = fresh();
    for (let daysAgo = 35; daysAgo >= 0; daysAgo -= 3.5) session(state, daysAgo, BENCH, flat);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toEqual({ sessions: 10, since: NOW - 35 * DAY });
    // A step up in the middle leaves too short a stretch.
    const newer = fresh();
    for (let daysAgo = 35; daysAgo >= 0; daysAgo -= 3.5) session(newer, daysAgo, BENCH, daysAgo > 21 ? flat : [[80, 9]]);
    expect(stalled(newer.workouts, idOf(newer, BENCH), NOW)).toBeNull();
  });

  it('six sessions spread over half a year were never a push', () => {
    const state = fresh();
    [200, 170, 140, 110, 80, 50, 20].forEach((daysAgo) => session(state, daysAgo, BENCH, flat));
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).toBeNull();
  });

  it('a lift given up weeks ago is left in peace', () => {
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, flat, flat, flat]);
    const id = idOf(state, BENCH);
    expect(stalled(state.workouts, id, NOW + 41 * DAY)).not.toBeNull(); // the oldest of the six is 83 days back
    expect(stalled(state.workouts, id, NOW + 43 * DAY)).toBeNull();
  });
});

describe('what counts as the same', () => {
  it('without weight, the reps are what has to go up', () => {
    const state = fresh();
    const pulls: Sets = [[null, 9], [null, 8]];
    weekly(state, 'Pull Up', [pulls, pulls, pulls, pulls, pulls, pulls, pulls]);
    expect(stalled(state.workouts, idOf(state, 'Pull Up'), NOW)).toEqual({ sessions: 6, since: NOW - 49 * DAY });
    session(state, 0, 'Pull Up', [[null, 10]]);
    expect(stalled(state.workouts, idOf(state, 'Pull Up'), NOW)).toBeNull();
  });

  it('dumbbells typed in as the pair are the same lift as one at a time', () => {
    const state = fresh();
    const press = 'Overhead Press (Dumbbell)';
    [49, 42, 35, 28].forEach((daysAgo) => session(state, daysAgo, press, [[24, 10]]));
    [21, 14, 7].forEach((daysAgo) => session(state, daysAgo, press, [[48, 10]], true)); // the pair: still 24 each
    expect(stalled(state.workouts, idOf(state, press), NOW)).toEqual({ sessions: 6, since: NOW - 49 * DAY });
  });

  it('each exercise is judged by itself', () => {
    const state = fresh();
    weekly(state, BENCH, [flat, flat, flat, flat, flat, flat, flat]);
    weekly(state, 'Squat (Barbell)', [[[100, 5]], [[102.5, 5]], [[105, 5]], [[107.5, 5]], [[110, 5]], [[112.5, 5]], [[115, 5]]]);
    expect(stalled(state.workouts, idOf(state, BENCH), NOW)).not.toBeNull();
    expect(stalled(state.workouts, idOf(state, 'Squat (Barbell)'), NOW)).toBeNull();
  });
});
