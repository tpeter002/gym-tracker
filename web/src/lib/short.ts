import { isCompound } from './exercises';
import { uid } from './ids';
import type { AppState, Exercise, Workout } from './types';
import { COUNTED, indirectMuscles, INDIRECT, workingSets } from './volume';
import type { CountedMuscle } from './volume';
import { addExercise, blankSet } from './workouts';

// The least that keeps what was built, for a week with time for one workout.
// In a review of the research, strength and size held for up to 32 weeks on
// one session a week and one set per exercise, as long as the weight stayed
// what it was — in younger adults; older ones may need two sessions and two
// or three sets to keep their size (Spiering 2021). The studies behind it mostly did several exercises for one
// muscle; here one lift stands for it, so it gets two sets.

const DAY = 86_400_000;
export const SHORT_SETS = 2;
/** What has been trained is read from this many days. */
export const SHORT_FROM_DAYS = 56;
/** A lift done only once in that time has no usual weight to keep. */
const LEAST_SESSIONS = 2;
export const SHORT_LIFTS_MOST = 6;
/** With fewer lifts than this it is just a workout, not a short one. */
export const SHORT_LIFTS_LEAST = 3;
/** Work along in nearly everything; no lift is picked for their sake. */
const NOT_NEEDED: readonly CountedMuscle[] = ['core', 'forearms'];

/** What a lift does for each muscle: all of it for its own, INDIRECT for those that help. */
const worksOn = (exercise: Exercise): Map<CountedMuscle, number> => new Map([
  ...indirectMuscles(exercise).map((muscle) => [muscle, INDIRECT] as const),
  ...((COUNTED as readonly string[]).includes(exercise.muscle) ? [[exercise.muscle as CountedMuscle, 1] as const] : []),
]);

/**
 * The fewest of the person's own lifts that cover every muscle they have been
 * training, help counting half. Each time the lift that adds the most, and of
 * two that add the same the one done more often, or else the compound one. A
 * muscle half covered by the others gets no lift of its own.
 */
export function shortWorkout(state: Pick<AppState, 'workouts' | 'exercises'>, now = Date.now()): Exercise[] {
  const done = new Map<string, Set<string>>();
  for (const { entry, workoutId } of workingSets(state.workouts, now - SHORT_FROM_DAYS * DAY, now + DAY)) {
    if (entry.exerciseId) done.set(entry.exerciseId, (done.get(entry.exerciseId) ?? new Set()).add(workoutId));
  }
  const sessions = (exercise: Exercise) => done.get(exercise.id)?.size ?? 0;
  const own = state.exercises
    .filter((exercise) => sessions(exercise) >= LEAST_SESSIONS && worksOn(exercise).size > 0)
    .sort((a, b) => sessions(b) - sessions(a) || Number(isCompound(b.name)) - Number(isCompound(a.name)) || a.name.localeCompare(b.name, 'en'));

  const open = new Map<CountedMuscle, number>();
  for (const exercise of own) {
    const muscle = exercise.muscle as CountedMuscle;
    if (!NOT_NEEDED.includes(muscle)) open.set(muscle, 1);
  }
  const adds = (exercise: Exercise) => [...worksOn(exercise)].reduce((total, [muscle, share]) => total + Math.min(share, open.get(muscle) ?? 0), 0);
  const chosen: Exercise[] = [];
  while (chosen.length < SHORT_LIFTS_MOST) {
    const left = own.filter((exercise) => !chosen.includes(exercise));
    const best = left.reduce<Exercise | null>((found, exercise) => (!found || adds(exercise) > adds(found) + 1e-9 ? exercise : found), null);
    if (!best || adds(best) <= INDIRECT) break;
    for (const [muscle, share] of worksOn(best)) open.set(muscle, Math.max(0, (open.get(muscle) ?? 0) - share));
    chosen.push(best);
  }
  return chosen.length >= SHORT_LIFTS_LEAST ? chosen : [];
}

/** Starts a workout of those lifts; every row shows last time's numbers, which is the weight to keep. */
export function startShort(state: AppState, now = Date.now()): string | null {
  const lifts = shortWorkout(state, now);
  if (lifts.length === 0) return null;
  const workout: Workout = { id: uid(), name: 'Short Workout', startedAt: now, endedAt: null, notes: '', entries: [] };
  state.workouts.push(workout);
  for (const { id } of lifts) addExercise(state, workout.id, id);
  for (const entry of workout.entries) {
    entry.sets = Array.from({ length: SHORT_SETS }, () => blankSet());
  }
  return workout.id;
}
