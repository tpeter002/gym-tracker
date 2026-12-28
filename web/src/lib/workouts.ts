import { uid } from './ids';
import type { AppState, Exercise, SetEntry, Workout, WorkoutEntry } from './types';

// Everything that changes a workout's shape lives here. The functions change
// the state they are given; the store runs them on a draft (see store.ts).

export function defaultWorkoutName(at: number = Date.now()): string {
  const hour = new Date(at).getHours();
  if (hour >= 5 && hour < 11) return 'Morning Workout';
  if (hour >= 11 && hour < 14) return 'Midday Workout';
  if (hour >= 14 && hour < 18) return 'Afternoon Workout';
  if (hour >= 18 && hour < 23) return 'Evening Workout';
  return 'Night Workout';
}

export const activeWorkout = (state: AppState) => state.workouts.find((workout) => workout.endedAt === null);

/** Finished workouts, newest first. */
export const finishedWorkouts = (state: AppState) =>
  state.workouts.filter((workout) => workout.endedAt !== null).sort((a, b) => b.startedAt - a.startedAt);

export const blankSet = (isWarmup = false): SetEntry =>
  ({ id: uid(), weight: null, reps: null, rpe: null, isWarmup, isDone: false });

const findWorkout = (state: AppState, id: string) => state.workouts.find((workout) => workout.id === id);
const findEntry = (state: AppState, workoutId: string, entryId: string) =>
  findWorkout(state, workoutId)?.entries.find((entry) => entry.id === entryId);

export function startEmpty(state: AppState, now = Date.now()): string {
  const workout: Workout = {
    id: uid(), name: defaultWorkoutName(now), startedAt: now, endedAt: null, notes: '', entries: [],
  };
  state.workouts.push(workout);
  return workout.id;
}

/**
 * Same exercises and set layout as the source. Values are left empty on
 * purpose: each row shows last time's numbers and takes them over when ticked.
 */
export function startRepeat(state: AppState, sourceId: string, now = Date.now(), name?: string): string | null {
  const source = findWorkout(state, sourceId);
  if (!source) return null;
  const names = new Map(state.exercises.map((exercise) => [exercise.id, exercise.name]));
  const entries: WorkoutEntry[] = [];
  for (const old of source.entries) {
    // An exercise deleted since then can't be logged against.
    const name = old.exerciseId ? names.get(old.exerciseId) : undefined;
    if (name === undefined) continue;
    entries.push({
      id: uid(), exerciseId: old.exerciseId, exerciseName: name, notes: '',
      sets: old.sets.map((set) => blankSet(set.isWarmup)),
      // Counted the same way as in the workout being repeated.
      ...(old.bothDumbbells ? { bothDumbbells: true } : {}),
    });
  }
  // Started from a routine it carries the routine's name, which may not be the name of the workout it was saved from.
  const workout: Workout = { id: uid(), name: name ?? source.name, startedAt: now, endedAt: null, notes: '', entries };
  state.workouts.push(workout);
  return workout.id;
}

// A routine is a finished workout kept under a name as a pattern: starting the
// routine repeats that workout. "Up next" works routines out from history;
// these are the ones made on purpose.

export const ROUTINE_NAME_MAX = 60;

/**
 * Keeps a finished workout as a routine. There is one routine per name
 * (whatever its capitals): saving another workout under a name in use moves
 * the routine to it, which is how a routine is brought up to date.
 */
export function saveAsRoutine(state: AppState, workoutId: string, name: string): void {
  const workout = findWorkout(state, workoutId);
  const routine = name.trim().slice(0, ROUTINE_NAME_MAX).trim();
  if (!workout || workout.endedAt === null || !routine) return;
  for (const other of state.workouts) {
    if (other.routine?.toLowerCase() === routine.toLowerCase()) delete other.routine;
  }
  workout.routine = routine;
}

export function removeRoutine(state: AppState, workoutId: string): void {
  const workout = findWorkout(state, workoutId);
  if (workout) delete workout.routine;
}

/** The routines, by name. */
export const savedRoutines = (state: AppState) =>
  state.workouts
    .filter((workout): workout is Workout & { routine: string } => workout.endedAt !== null && Boolean(workout.routine))
    .sort((a, b) => a.routine.localeCompare(b.routine, 'en'));

export function addExercise(state: AppState, workoutId: string, exerciseId: string): void {
  const workout = findWorkout(state, workoutId);
  const exercise = state.exercises.find((candidate) => candidate.id === exerciseId);
  if (!workout || !exercise) return;
  // Mirror last time's set count so the "previous" column lines up.
  const last = previousEntry(state.workouts, exerciseId);
  const previous = last ? last.sets.filter((set) => set.isDone) : [];
  const sets = previous.length > 0
    ? previous.map((set) => blankSet(set.isWarmup))
    : [blankSet(), blankSet(), blankSet()];
  const entry: WorkoutEntry = { id: uid(), exerciseId, exerciseName: exercise.name, notes: '', sets };
  // Dumbbells are counted the way they were last time, so nobody has to say it twice.
  if (last?.bothDumbbells && takesDumbbells(exercise)) entry.bothDumbbells = true;
  workout.entries.push(entry);
}

// Dumbbell weights get logged two ways — one dumbbell, or the pair together —
// sometimes by the same person. Each entry remembers which it was, so the
// numbers can be compared whichever way they were typed.

/** Whether an exercise's entries can say how its dumbbells were counted. */
export const takesDumbbells = (exercise: Pick<Exercise, 'equipment'> | undefined) => exercise?.equipment === 'dumbbell';

/** Says which way an entry's weights were typed in. Works on finished workouts too, to put old ones right. */
export function setBothDumbbells(state: AppState, workoutId: string, entryId: string, both: boolean): void {
  const entry = findEntry(state, workoutId, entryId);
  if (!entry) return;
  if (both) entry.bothDumbbells = true;
  else delete entry.bothDumbbells;
}

/** A weight typed in one way of counting dumbbells, said in the other. */
export function dumbbellWeight(kg: number | null, fromBoth: boolean, toBoth: boolean): number | null {
  if (kg === null || fromBoth === toBoth) return kg;
  return toBoth ? kg * 2 : kg / 2;
}

/** A set's weight as one dumbbell, whichever way its entry was logged. For anything but dumbbells: as it is. */
export const weightEach = (entry: WorkoutEntry, set: SetEntry) => dumbbellWeight(set.weight, entry.bothDumbbells === true, false);

export function addSet(state: AppState, workoutId: string, entryId: string): void {
  findEntry(state, workoutId, entryId)?.sets.push(blankSet());
}

export function updateSet(state: AppState, workoutId: string, entryId: string, setId: string, patch: Partial<SetEntry>): void {
  const set = findEntry(state, workoutId, entryId)?.sets.find((candidate) => candidate.id === setId);
  if (!set) return;
  Object.assign(set, patch);
  if (!set.isDone) delete set.doneAt; // a set that isn't done has no moment it was
}

export function deleteSet(state: AppState, workoutId: string, entryId: string, setId: string): void {
  const entry = findEntry(state, workoutId, entryId);
  if (entry) entry.sets = entry.sets.filter((set) => set.id !== setId);
}

export function removeEntry(state: AppState, workoutId: string, entryId: string): void {
  const workout = findWorkout(state, workoutId);
  if (workout) workout.entries = workout.entries.filter((entry) => entry.id !== entryId);
}

/** Swaps an exercise with its neighbour (`offset` −1 = up, +1 = down). */
export function moveEntry(state: AppState, workoutId: string, entryId: string, offset: -1 | 1): void {
  const entries = findWorkout(state, workoutId)?.entries;
  if (!entries) return;
  const index = entries.findIndex((entry) => entry.id === entryId);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= entries.length) return;
  [entries[index], entries[target]] = [entries[target], entries[index]];
}

/** The exercise as it was logged in the most recent finished workout containing it (with a completed set). */
export function previousEntry(workouts: readonly Workout[], exerciseId: string, before = Infinity): WorkoutEntry | null {
  let latest: { startedAt: number; entry: WorkoutEntry } | null = null;
  for (const workout of workouts) {
    // `before`: for a workout being edited afterwards, "last time" is the session before it, not itself or a later one.
    if (workout.endedAt === null || workout.startedAt >= before) continue;
    for (const entry of workout.entries) {
      if (entry.exerciseId !== exerciseId || !entry.sets.some((set) => set.isDone)) continue;
      if (!latest || workout.startedAt > latest.startedAt) latest = { startedAt: workout.startedAt, entry };
    }
  }
  return latest ? latest.entry : null;
}

/**
 * Completed sets from the most recent finished workout containing the
 * exercise. With `both` given, their weights are said the way the asking
 * entry counts its dumbbells, so "previous" always lines up with what is typed.
 */
export function previousSets(workouts: readonly Workout[], exerciseId: string, both?: boolean, before = Infinity): SetEntry[] {
  const last = previousEntry(workouts, exerciseId, before);
  if (!last) return [];
  const done = last.sets.filter((set) => set.isDone);
  const lastBoth = last.bothDumbbells === true;
  if (both === undefined || both === lastBoth) return done;
  return done.map((set) => ({ ...set, weight: dumbbellWeight(set.weight, lastBoth, both) }));
}

/**
 * The weight of the set that is up next in an entry: what is typed into its
 * first unticked row, else what that row did last time (`previous`, row for
 * row), else the last weight ticked off. Null when none of them says.
 */
export function nextWeight(sets: readonly SetEntry[], previous: readonly SetEntry[]): number | null {
  const index = sets.findIndex((set) => !set.isDone);
  if (index >= 0) {
    const coming = sets[index].weight ?? previous[index]?.weight ?? null;
    if (coming !== null) return coming;
  }
  return sets.findLast((set) => set.isDone && set.weight !== null)?.weight ?? null;
}

export const hasCompletedSets = (workout: Workout) =>
  workout.entries.some((entry) => entry.sets.some((set) => set.isDone));

export const hasOpenSets = (workout: Workout) =>
  workout.entries.some((entry) => entry.sets.some((set) => !set.isDone));

/** What a workout is left as once it is done with: only what was ticked, a name, and nothing it did still "to try". */
function settle(state: AppState, workout: Workout): void {
  for (const entry of workout.entries) entry.sets = entry.sets.filter((set) => set.isDone);
  workout.entries = workout.entries.filter((entry) => entry.sets.length > 0);

  const performed = new Set(workout.entries.map((entry) => entry.exerciseId));
  for (const exercise of state.exercises) {
    if (exercise.wantToTry && performed.has(exercise.id)) exercise.wantToTry = false;
  }
  if (!workout.name.trim()) workout.name = defaultWorkoutName(workout.startedAt);
}

/** Drops unticked sets and empty exercises, then closes the workout. */
export function finishWorkout(state: AppState, workoutId: string, endedAt = Date.now()): void {
  const workout = findWorkout(state, workoutId);
  if (!workout) return;
  settle(state, workout);
  workout.endedAt = endedAt;
}

// A finished workout can be opened again to put a wrong number right. It is
// edited in place, with the same tools as a running one, and stays finished.

/** Ends an edit of a finished workout: the same tidying as finishing, without touching when it ended. */
export function finishEditing(state: AppState, workoutId: string): void {
  const workout = findWorkout(state, workoutId);
  if (workout && workout.endedAt !== null) settle(state, workout);
}

/** Puts a workout back as it was when the edit began. */
export function restoreWorkout(state: AppState, snapshot: Workout): void {
  const index = state.workouts.findIndex((workout) => workout.id === snapshot.id);
  if (index >= 0) state.workouts[index] = snapshot;
}

/**
 * Moves a finished workout to another start (it keeps its length), or gives it
 * another end (which changes its length). An end at or before the start is refused.
 */
export function setWorkoutTimes(state: AppState, workoutId: string, times: { startedAt?: number; endedAt?: number }): void {
  const workout = findWorkout(state, workoutId);
  if (!workout || workout.endedAt === null) return;
  if (times.startedAt !== undefined && Number.isFinite(times.startedAt)) {
    const moved = times.startedAt - workout.startedAt;
    workout.endedAt += moved;
    workout.startedAt = times.startedAt;
    for (const set of workout.entries.flatMap((entry) => entry.sets)) {
      if (set.doneAt !== undefined) set.doneAt += moved;
    }
  }
  if (times.endedAt !== undefined && Number.isFinite(times.endedAt) && times.endedAt > workout.startedAt) {
    workout.endedAt = times.endedAt;
  }
}

export function deleteWorkout(state: AppState, workoutId: string): void {
  state.workouts = state.workouts.filter((workout) => workout.id !== workoutId);
}

// --- reading ---------------------------------------------------------------------

export const doneSets = (workout: Workout) =>
  workout.entries.flatMap((entry) => entry.sets).filter((set) => set.isDone);

/**
 * Weight × reps over the working sets. Dumbbells count as one dumbbell however
 * they were typed in, so the same session logged either way has the same volume.
 */
export const volumeKg = (workout: Workout) =>
  workout.entries.reduce((total, entry) => total + entry.sets
    .filter((set) => set.isDone && !set.isWarmup)
    .reduce((sum, set) => sum + (weightEach(entry, set) ?? 0) * (set.reps ?? 0), 0), 0);

export const durationSeconds = (workout: Workout, now = Date.now()) =>
  ((workout.endedAt ?? now) - workout.startedAt) / 1000;

/** Working sets are numbered 1, 2, 3…; warm-ups show "W" and don't count. */
export function rowLabels(sets: readonly SetEntry[]): string[] {
  let number = 0;
  return sets.map((set) => (set.isWarmup ? 'W' : String(++number)));
}

/** Reps past this add nothing to an estimate: a 30-rep set says little about what could be lifted once. */
export const MAX_REPS_FOR_ESTIMATE = 12;

/** Epley's estimate of a one-rep max. The one rule for it: records and ranks both use this. */
export function oneRepMax(weight: number, reps: number): number {
  return reps === 1 ? weight : weight * (1 + Math.min(reps, MAX_REPS_FOR_ESTIMATE) / 30);
}

/** The estimate for a logged set; null for one without weight or reps. */
export function estimatedOneRepMax(set: SetEntry): number | null {
  if (!set.weight || !set.reps || set.weight <= 0 || set.reps <= 0) return null;
  return oneRepMax(set.weight, set.reps);
}

export interface Session {
  workout: Workout;
  entry: WorkoutEntry;
}

/** Every finished session of an exercise with at least one completed set, newest first. */
export function sessionsFor(workouts: readonly Workout[], exerciseId: string): Session[] {
  const sessions: Session[] = [];
  for (const workout of workouts) {
    if (workout.endedAt === null) continue;
    for (const entry of workout.entries) {
      if (entry.exerciseId === exerciseId && entry.sets.some((set) => set.isDone)) sessions.push({ workout, entry });
    }
  }
  return sessions.sort((a, b) => b.workout.startedAt - a.workout.startedAt);
}
