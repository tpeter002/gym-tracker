import { LIFT_MIN_SETS } from './effort';
import { carriesBodyWeight, isCompound } from './exercises';
import { median, sum } from './numbers';
import { fmtRest } from './rest';
import { byTone } from './sources';
import type { Statement } from './sources';
import type { AppState, Settings, Workout } from './types';
import { fmtNumber } from './units';
import { PERIOD_DAYS } from './volume';
import { estimatedOneRepMax, sessionsFor, weightEach } from './workouts';

// How heavy the sets are and how long the rests between them. Both are about
// strength, and so about one lift at a time: size goes by the weekly sets of a
// muscle, whichever lifts they come from (volume.ts).

const DAY = 86_400_000;
const MINUTE = 60_000;
/** From this share of the one-rep max on a set is heavy: the programmes that brought the most strength (Currier 2023). */
export const HEAVY = 0.8;
/** What a lift's max is estimated from: its best set of the twelve weeks up to the session. */
export const MAX_FROM_DAYS = 84;

/** Closer together than this two sets were ticked off in one go, afterwards; further apart, something else came between. */
export const LEAST_GAP = 20_000;
export const MOST_GAP = 15 * MINUTE;
/** With fewer rests timed than this, nothing is said of them. */
export const MIN_GAPS = 8;
/** Under this a rest is short for a lift with many joints, by the review of trained lifters (Grgic 2018)… */
export const SHORT_COMPOUND = 120;
/** …and under this for any (Singer 2024). In seconds, both. */
export const SHORT_REST = 60;

export interface LoadedSet {
  time: number;
  /** Its weight as a share of the estimated one-rep max. */
  share: number;
}

/** A lift's working sets with a weight, each against the max its log shows at the time. Oldest session first. */
export function loadedSets(workouts: readonly Workout[], exercise: { id: string; name: string }): LoadedSet[] {
  if (carriesBodyWeight(exercise.name)) return []; // only what was added is typed in
  const sessions = sessionsFor(workouts, exercise.id).reverse().flatMap(({ workout, entry }) => {
    const sets = entry.sets.flatMap((set) => {
      const weight = weightEach(entry, set);
      const max = estimatedOneRepMax({ ...set, weight });
      return set.isDone && !set.isWarmup && weight !== null && max !== null ? [{ weight, max }] : [];
    });
    return sets.length > 0 ? [{ time: workout.startedAt, sets, best: Math.max(...sets.map(({ max }) => max)) }] : [];
  });
  return sessions.flatMap(({ time, sets }, index) => {
    const max = Math.max(...sessions.slice(0, index + 1).filter((earlier) => earlier.time >= time - MAX_FROM_DAYS * DAY).map(({ best }) => best));
    return sets.map(({ weight }) => ({ time, share: weight / max }));
  });
}

/** A hair of room, so that a unit conversion doesn't decide it. */
export const isHeavy = ({ share }: LoadedSet) => share >= HEAVY - 1e-6;

export interface LiftLoad {
  exerciseId: string;
  name: string;
  sets: number;
  heavy: number;
}

/** The lifts of the last four weeks by how many of their sets were heavy, the most-done first. */
export function liftLoads(state: Pick<AppState, 'workouts' | 'exercises'>, now = Date.now()): LiftLoad[] {
  const from = now - PERIOD_DAYS * DAY;
  return state.exercises.flatMap((exercise) => {
    const recent = loadedSets(state.workouts, exercise).filter(({ time }) => time >= from && time <= now + DAY);
    return recent.length >= LIFT_MIN_SETS ? [{ exerciseId: exercise.id, name: exercise.name, sets: recent.length, heavy: recent.filter(isHeavy).length }] : [];
  }).sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name, 'en'));
}

export interface Rests {
  /** How many were timed over the last four weeks. */
  count: number;
  /** The usual time from one tick to the next, in seconds, the set itself included; null without any. */
  compound: number | null;
  other: number | null;
}

/** How long the rests between working sets really are, for workouts that were ticked off as they went. */
export function rests(workouts: readonly Workout[], now = Date.now()): Rests {
  const [compound, other]: number[][] = [[], []];
  for (const workout of workouts) {
    if (workout.endedAt === null || workout.startedAt < now - PERIOD_DAYS * DAY || workout.startedAt > now + DAY) continue;
    for (const entry of workout.entries) {
      const ticks = entry.sets.filter((set) => set.isDone && !set.isWarmup).map((set) => set.doneAt);
      for (let index = 1; index < ticks.length; index++) {
        const [before, after] = [ticks[index - 1], ticks[index]];
        if (before === undefined || after === undefined) continue;
        const gap = after - before;
        if (gap >= LEAST_GAP && gap <= MOST_GAP) (isCompound(entry.exerciseName) ? compound : other).push(gap / 1000);
      }
    }
  }
  return {
    count: compound.length + other.length,
    compound: compound.length > 0 ? median(compound) : null,
    other: other.length > 0 ? median(other) : null,
  };
}

function heavyStatement(lifts: readonly LiftLoad[]): Statement {
  const size = 'For size the weight made no difference in 28 studies whose sets went to failure: what counts there is all the sets a muscle gets in a week, whichever lifts they come from.';
  const strength = 'For strength, the programmes that came out on top in 178 studies used more than 80% of the most one could lift once.';
  const [sets, heavy] = [sum(lifts.map((lift) => lift.sets)), sum(lifts.map((lift) => lift.heavy))];
  if (sets === 0) {
    return {
      id: 'heavy', tone: 'info', evidence: 'solid', sources: ['currier2023', 'lopez2021'],
      title: 'No lift with weight often enough', text: `This looks at lifts with ${LIFT_MIN_SETS} weighted sets or more in the last four weeks. ${strength} ${size}`,
    };
  }
  return {
    id: 'heavy', tone: 'info', evidence: 'solid', sources: ['currier2023', 'lopez2021'],
    title: heavy === 0 ? 'No heavy sets' : `${fmtNumber((heavy / sets) * 100, 0)}% of sets are heavy`,
    text: `${heavy === 0 ? 'None' : heavy} of ${sets} over the last four weeks had 80% of the lift's estimated max or more on the bar. ${strength} ${size}`,
  };
}

function restStatement({ count, compound, other }: Rests): Statement {
  const studies = 'A review of 23 studies found that trained people need more than two minutes to get the most strength, and three beat one in 21 trained men; ' +
    'the newest pooling, of 21 trials, could not settle it. For size, more than one minute was a little better and more than a minute and a half no better still.';
  const sources: Statement['sources'] = ['grgic2018', 'schoenfeld2016', 'men2026', 'singer2024'];
  if (count < MIN_GAPS) {
    return {
      id: 'rests', tone: 'info', evidence: 'thin', sources,
      title: 'Rests are timed from now on',
      text: `The app now keeps when each set is ticked off, and says how long you really rest once ${MIN_GAPS} rests are in. Imported workouts don't have those times. ${studies}`,
    };
  }
  const usual = [
    ...(compound !== null ? [`${fmtRest(compound)} on lifts that use many joints`] : []),
    ...(other !== null ? [`${fmtRest(other)} on the others`] : []),
  ].join(' and ');
  const measured = `From one tick to the next, the set itself included, it is usually ${usual}.`;
  if (compound !== null && compound < SHORT_COMPOUND) {
    return { id: 'rests', tone: 'watch', evidence: 'thin', sources, title: 'Short rests on the big lifts', text: `${measured} ${studies}` };
  }
  if (other !== null && other < SHORT_REST) {
    return { id: 'rests', tone: 'watch', evidence: 'thin', sources, title: 'Rests of under a minute', text: `${measured} ${studies}` };
  }
  return {
    id: 'rests', tone: 'ok', evidence: 'thin', sources,
    title: 'Rests are long enough', text: `${measured} ${studies} Whether five minutes beat three is open; what longer rests cost is time.`,
  };
}

export const loadStatements = (state: Pick<AppState, 'workouts' | 'exercises'>, now = Date.now()): Statement[] =>
  byTone([heavyStatement(liftLoads(state, now)), restStatement(rests(state.workouts, now))]);

/** What the timer is set to, beside what was measured. */
export const restSetting = (seconds: number, settings: Pick<Settings, 'restSeconds'>) => (settings.restSeconds > 0 ? `set to ${fmtRest(seconds)}` : 'timer off');
