import { weekStart, weekStarts } from './calendar';
import { guessMuscle, normalizeName } from './exercises';
import { byTone } from './sources';
import type { Statement } from './sources';
import { muscleTitle } from './types';
import type { AppState, Exercise, MuscleGroup, SetEntry, Workout, WorkoutEntry } from './types';
import { fmtList, fmtNumber } from './units';

// How many sets each muscle gets in a week — the part of a training log that
// the research on growth says most about.

const DAY = 86_400_000;
/** The stretch looked at: the last four weeks, against the four before them. */
export const PERIOD_DAYS = 28;
/** The three groups the pooled studies compared: under 5 weekly sets, 5 to 9, 10 or more (Schoenfeld 2017). */
export const FEW_SETS = 5;
export const MANY_SETS = 10;
/** A set that works a muscle without being meant for it counts half (Pelland 2026: that fitted 67 studies best). */
export const INDIRECT = 0.5;
/** A muscle fell back when it lost at least this share of its sets, and at least this many a week. The app's own line. */
export const FELL_SHARE = 1 / 3;
export const FELL_SETS = 3;

/** The muscles sets are counted for. A lift filed under full body, cardio or other belongs to none of them. */
export const COUNTED = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core', 'forearms'] as const;
export type CountedMuscle = (typeof COUNTED)[number];
/** Work in nearly every lift without being counted for it, so few sets of their own say little about them. */
const NOT_FLAGGED: readonly CountedMuscle[] = ['core', 'forearms'];

const isCounted = (muscle: MuscleGroup): muscle is CountedMuscle => (COUNTED as readonly string[]).includes(muscle);

// Which other muscles a lift works, by what its name says it is. The studies
// each decided this for their own lifts; this list is the app's own judgement.
const INDIRECT_RULES: Partial<Record<CountedMuscle, [RegExp, CountedMuscle[]][]>> = {
  chest: [[/press|bench|push ?up|dip/, ['triceps', 'shoulders']]],
  shoulders: [[/press|military/, ['triceps']]],
  triceps: [[/dip|bench|push ?up/, ['chest', 'shoulders']]],
  back: [
    [/\brow\b|pull ?up|chin ?up|pull ?down/, ['biceps']],
    [/deadlift|back extension|good morning|rack pull/, ['glutes', 'hamstrings']],
  ],
  biceps: [[/chin ?up|pull ?up/, ['back']], [/hammer|reverse/, ['forearms']]],
  quads: [[/squat|leg press|lunge|step/, ['glutes']]],
  hamstrings: [[/deadlift|rdl|romanian|stiff|good morning/, ['glutes']]],
  glutes: [[/thrust|bridge|pull through|deadlift/, ['hamstrings']]],
};

export function indirectMuscles(exercise: Pick<Exercise, 'name' | 'muscle'>): CountedMuscle[] {
  if (!isCounted(exercise.muscle)) return [];
  const name = normalizeName(exercise.name);
  return INDIRECT_RULES[exercise.muscle]?.find(([pattern]) => pattern.test(name))?.[1] ?? [];
}

export interface WorkingSet {
  time: number;
  workoutId: string;
  entry: WorkoutEntry;
  set: SetEntry;
}

/** The ticked sets of finished workouts begun from `from` up to `to`, warm-ups left out. */
export function workingSets(workouts: readonly Workout[], from = -Infinity, to = Infinity): WorkingSet[] {
  return workouts
    .filter((workout) => workout.endedAt !== null && workout.startedAt >= from && workout.startedAt < to)
    .flatMap((workout) => workout.entries.flatMap((entry) => entry.sets
      .filter((set) => set.isDone && !set.isWarmup)
      .map((set) => ({ time: workout.startedAt, workoutId: workout.id, entry, set }))));
}

export interface MuscleSets {
  direct: number;
  /** Sets meant for another muscle; each adds INDIRECT to the total. */
  indirect: number;
}

/** The sets of each muscle, the indirect ones apart. */
export function setsPerMuscle(sets: readonly WorkingSet[], exercises: readonly Exercise[]): Record<CountedMuscle, MuscleSets> {
  const known = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  const totals = Object.fromEntries(COUNTED.map((muscle) => [muscle, { direct: 0, indirect: 0 }])) as Record<CountedMuscle, MuscleSets>;
  for (const { entry } of sets) {
    const exercise = entry.exerciseId ? known.get(entry.exerciseId) : undefined;
    if (!exercise || !isCounted(exercise.muscle)) continue;
    totals[exercise.muscle].direct++;
    for (const muscle of indirectMuscles(exercise)) totals[muscle].indirect++;
  }
  return totals;
}

export const fractional = ({ direct, indirect }: MuscleSets) => direct + indirect * INDIRECT;

export interface MuscleVolume {
  muscle: CountedMuscle;
  /** A week, over the last four. */
  direct: number;
  indirect: number;
  /** The two together, an indirect set counting half. */
  sets: number;
  /** The same total for the four weeks before; null when the log doesn't reach over them. */
  before: number | null;
}

/** A lift done lately that is counted for no muscle, and the one its name suggests. */
export interface Unplaced {
  exercise: Exercise;
  sets: number;
  suggestion: CountedMuscle | null;
}

export interface Volume {
  /** All of COUNTED, most sets first. */
  muscles: MuscleVolume[];
  unplaced: Unplaced[];
  /** Workouts in the last four weeks. */
  workouts: number;
  /** Over how many weeks the sets are averaged: four, or fewer when the log is younger. */
  weeks: number;
}

export function volume(state: Pick<AppState, 'workouts' | 'exercises'>, now = Date.now()): Volume {
  const finished = state.workouts.filter((workout) => workout.endedAt !== null);
  const first = Math.min(...finished.map((workout) => workout.startedAt));
  const from = now - PERIOD_DAYS * DAY;
  const recent = workingSets(finished, from, now + DAY);
  const weeks = Math.min(PERIOD_DAYS / 7, Math.max(1, (now - first) / (7 * DAY)));
  const lately = setsPerMuscle(recent, state.exercises);
  const earlier = first <= from - (PERIOD_DAYS - 7) * DAY ? setsPerMuscle(workingSets(finished, from - PERIOD_DAYS * DAY, from), state.exercises) : null;

  const unplaced = new Map<string, Unplaced>();
  for (const { entry } of recent) {
    const exercise = state.exercises.find((candidate) => candidate.id === entry.exerciseId);
    if (!exercise || (exercise.muscle !== 'other' && exercise.muscle !== 'fullBody')) continue;
    const guess = guessMuscle(exercise.name);
    const held = unplaced.get(exercise.id) ?? { exercise, sets: 0, suggestion: isCounted(guess) ? guess : null };
    unplaced.set(exercise.id, { ...held, sets: held.sets + 1 });
  }
  return {
    muscles: COUNTED.map((muscle) => ({
      muscle,
      direct: lately[muscle].direct / weeks,
      indirect: lately[muscle].indirect / weeks,
      sets: fractional(lately[muscle]) / weeks,
      before: earlier && fractional(earlier[muscle]) / (PERIOD_DAYS / 7),
    })).sort((a, b) => b.sets - a.sets),
    unplaced: [...unplaced.values()].sort((a, b) => b.sets - a.sets),
    workouts: new Set(recent.map((set) => set.workoutId)).size,
    weeks,
  };
}

/** A muscle's sets in each of the last `weeks` calendar weeks, oldest first; the last one is still running. */
export function weeklySets(state: Pick<AppState, 'workouts' | 'exercises'>, muscle: CountedMuscle, now = Date.now(), weeks = 12): { start: number; value: number }[] {
  const starts = weekStarts(now, weeks);
  const byWeek = new Map<number, WorkingSet[]>(starts.map((start) => [start, []]));
  for (const set of workingSets(state.workouts, starts[0])) byWeek.get(weekStart(set.time))?.push(set);
  return starts.map((start) => ({ start, value: fractional(setsPerMuscle(byWeek.get(start)!, state.exercises)[muscle]) }));
}

const fell = ({ sets, before }: MuscleVolume) => before !== null && before - sets >= FELL_SETS && (before - sets) / before >= FELL_SHARE;
const name = (muscle: CountedMuscle) => muscleTitle(muscle).toLowerCase();
const count = (sets: number) => fmtNumber(sets, 1);

/** What the weekly sets say. */
export function volumeStatements({ muscles, workouts, weeks }: Volume): Statement[] {
  if (workouts === 0) {
    return [{
      id: 'volume', tone: 'info', evidence: 'solid', sources: [],
      title: 'No lifting in the last four weeks', text: 'Sets are counted over the last four weeks, and there are no finished workouts in them.',
    }];
  }
  if (weeks < 2) {
    return [{
      id: 'volume', tone: 'info', evidence: 'solid', sources: [],
      title: 'Too early to tell', text: 'A week or so of workouts is not a pattern yet. This says something once the log reaches back two weeks.',
    }];
  }
  const said: Statement[] = [];
  const flagged = muscles.filter(({ muscle }) => !NOT_FLAGGED.includes(muscle));
  const few = flagged.filter(({ sets }) => sets < FEW_SETS);
  if (few.length > 0) {
    said.push({
      id: 'few', tone: 'watch', evidence: 'solid', sources: ['schoenfeld2017', 'pelland2026', 'bickel2011'],
      title: `Little work for ${fmtList(few.map(({ muscle }) => name(muscle)))}`,
      text: `Sets a week — ${few.map((item) => `${name(item.muscle)}: ${item.sets === 0 ? 'none' : count(item.sets)}${fell(item) ? `, down from ${count(item.before!)}` : ''}`).join('; ')}. ` +
        'Muscles grow more the more weekly sets they get, each added set bringing a little less than the last; under 5 was the lowest group in the studies. ' +
        'To keep what is there takes far less: in young adults a third of the work held on to it for 32 weeks.',
    });
  }
  const back = flagged.filter((item) => item.sets >= FEW_SETS && fell(item));
  if (back.length > 0) {
    said.push({
      id: 'fell', tone: 'watch', evidence: 'solid', sources: ['pelland2026', 'bickel2011'],
      title: back.length >= flagged.length / 2 ? 'Fewer sets all round' : `Fewer sets for ${fmtList(back.map(({ muscle }) => name(muscle)))}`,
      text: `Sets a week, against the four weeks before — ${back.map((item) => `${name(item.muscle)}: ${count(item.before!)} → ${count(item.sets)}`).join('; ')}. ` +
        'Fewer sets mean slower gains, not lost ones: what was built is kept on much less than it took to build.',
    });
  }
  if (said.length === 0) {
    const many = flagged.filter(({ sets }) => sets >= MANY_SETS).length;
    said.push({
      id: 'volume', tone: 'ok', evidence: 'solid', sources: ['schoenfeld2017', 'pelland2026', 'bazValle2022'],
      title: many === flagged.length ? 'Ten sets a week or more for every major muscle' : 'Every major muscle gets five sets a week or more',
      text: `${many} of ${flagged.length} get ten or more, the highest group in the studies. For trained young adults one review puts the useful range at 12 to 20 a week; ` +
        'beyond that only the triceps clearly gained more.',
    });
  }
  return byTone(said);
}
