import { newExercise } from '../../src/lib/exercises';
import { dayId } from '../../src/lib/days';
import { emptyState } from '../../src/lib/types';
import type { Activity, AppState, Exercise, MuscleGroup, Reading, Workout } from '../../src/lib/types';

// Made-up logs for the tests of the Analysis pages.

export const DAY = 86_400_000;
export const NOW = new Date(2026, 11, 20, 18, 0).getTime();
export const ago = (days: number) => NOW - days * DAY;

export const lift = (name: string, muscle: MuscleGroup): Exercise => ({ ...newExercise(name, muscle, 'barbell', false), id: name });

export interface Done {
  sets?: number;
  weight?: number | null;
  reps?: number;
  rpe?: number | null;
  warmups?: number;
  /** Seconds from one tick to the next; without it nobody knows when the sets were done. */
  every?: number;
}

let made = 0;
/** A finished workout `days` ago: each lift with so many equal sets. */
export function workout(days: number, lifts: Record<string, Done>): Workout {
  const id = `w${++made}`;
  return {
    id, name: 'Session', startedAt: ago(days), endedAt: ago(days) + 3_600_000, notes: '',
    entries: Object.entries(lifts).map(([name, { sets = 3, weight = 100, reps = 5, rpe = null, warmups = 0, every }]) => ({
      id: `${id}-${name}`, exerciseId: name, exerciseName: name, notes: '',
      sets: Array.from({ length: warmups + sets }, (_, index) => ({ id: `${id}-${name}-${index}`, weight, reps, rpe, isWarmup: index < warmups, isDone: true,
        ...(every === undefined ? {} : { doneAt: ago(days) + index * every * 1000 }) })),
    })),
  };
}

export const log = (exercises: Exercise[], workouts: Workout[], more: Partial<AppState> = {}): AppState => ({ ...emptyState(), exercises, workouts, ...more });

export const run = (days: number, values: Partial<Activity> = {}): Activity => ({
  id: `a${++made}`, day: dayId(ago(days)), startedAt: ago(days), kind: 'run', indoor: true, seconds: 1800, meters: 5000, averageHR: 140,
  moderateMinutes: 10, vigorousMinutes: 20, ...values,
});

export const night = (days: number, values: Partial<Reading> = {}): Reading => ({
  id: dayId(ago(days)), hrv: null, hrvStatus: null, sleepSeconds: null, sleepStart: null, sleepEnd: null, sleepScore: null, restingHR: null,
  stress: null, batteryHigh: null, batteryLow: null, steps: null, ...values,
});

/** One of something for each of the days `from` … `to` ago, `every` so many days. */
export const over = <Item>(from: number, to: number, every: number, make: (days: number, index: number) => Item): Item[] =>
  Array.from({ length: Math.floor((from - to) / every) + 1 }, (_, index) => make(from - index * every, index));
