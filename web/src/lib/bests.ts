import type { SetEntry, Workout } from './types';
import { estimatedOneRepMax, weightEach } from './workouts';

// Personal bests: the sets of a workout that beat everything done before it.
// A rank step is a big event and rare; most progress is a set a little better
// than the last best, and that is what this finds.

/**
 * best — the highest estimated one-rep max so far. heaviest — the most weight
 * so far, by a set that is not also the best. reps — the most reps so far in
 * a set without weight.
 */
export type BestKind = 'best' | 'heaviest' | 'reps';

export const BEST_TITLES: Record<BestKind, string> = { best: 'Best set', heaviest: 'Heaviest', reps: 'Most reps' };

export interface NewBest {
  kind: BestKind;
  entryId: string;
  exerciseId: string;
  exerciseName: string;
  /** The set as it was typed in. */
  set: SetEntry;
  /** Whether it is still the one to beat when the workout is over; an earlier best of the same workout is not. */
  stands: boolean;
}

/** What an exercise stood at; 0 where there was nothing to stand on. Weights count one dumbbell, however typed. */
export interface Standing {
  oneRepMax: number;
  weight: number;
  reps: number;
}

/** Rounding in a unit conversion must not make a record of the same weight lifted again. */
export const beats = (value: number, standing: number) => standing > 0 && value > standing + 1e-6;

/** What one working set adds to a standing: nothing is a record against a standing of 0, but it is counted. */
export function measure(weight: number | null, set: SetEntry): Standing {
  const each = weight !== null && weight > 0 ? weight : 0;
  const reps = set.reps !== null && set.reps > 0 ? set.reps : 0;
  if (each === 0) return { oneRepMax: 0, weight: 0, reps };
  return { oneRepMax: estimatedOneRepMax({ ...set, weight: each }) ?? 0, weight: each, reps: 0 };
}

export const raise = (standing: Standing, by: Standing): void => {
  standing.oneRepMax = Math.max(standing.oneRepMax, by.oneRepMax);
  standing.weight = Math.max(standing.weight, by.weight);
  standing.reps = Math.max(standing.reps, by.reps);
};

/**
 * The sets of `workout` that set a personal best, in the order they were done.
 * Each is measured against every finished workout that began before this one
 * and against the sets above it, so only real steps up count. An exercise's
 * first sets with weight, or first without, have nothing to beat and are not
 * records. Warm-ups and unticked sets never count.
 */
export function newBests(workouts: readonly Workout[], workout: Workout): NewBest[] {
  const mine = new Set(workout.entries.flatMap((entry) => (entry.exerciseId ? [entry.exerciseId] : [])));
  const standings = new Map<string, Standing>();
  for (const other of workouts) {
    if (other.id === workout.id || other.endedAt === null || other.startedAt >= workout.startedAt) continue;
    for (const entry of other.entries) {
      if (!entry.exerciseId || !mine.has(entry.exerciseId)) continue;
      const standing = standings.get(entry.exerciseId) ?? { oneRepMax: 0, weight: 0, reps: 0 };
      for (const set of entry.sets) {
        if (set.isDone && !set.isWarmup) raise(standing, measure(weightEach(entry, set), set));
      }
      standings.set(entry.exerciseId, standing);
    }
  }

  const found: (NewBest & { done: Standing })[] = [];
  for (const entry of workout.entries) {
    const standing = entry.exerciseId ? standings.get(entry.exerciseId) : undefined;
    if (!entry.exerciseId || !standing) continue; // never done before, or deleted since
    for (const set of entry.sets) {
      if (!set.isDone || set.isWarmup) continue;
      const done = measure(weightEach(entry, set), set);
      const kind: BestKind | null = beats(done.oneRepMax, standing.oneRepMax) ? 'best'
        : beats(done.weight, standing.weight) ? 'heaviest'
          : beats(done.reps, standing.reps) ? 'reps' : null;
      if (kind) found.push({ kind, entryId: entry.id, exerciseId: entry.exerciseId, exerciseName: entry.exerciseName, set, stands: true, done });
      raise(standing, done);
    }
  }
  // By now each standing is where the workout left it: a best that a later set went past no longer stands.
  const measured: Record<BestKind, keyof Standing> = { best: 'oneRepMax', heaviest: 'weight', reps: 'reps' };
  return found.map(({ done, ...best }) => {
    const field = measured[best.kind];
    return { ...best, stands: !beats(standings.get(best.exerciseId)![field], done[field]) };
  });
}
