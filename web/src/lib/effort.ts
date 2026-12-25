import { weekStart, weekStarts } from './calendar';
import { mean } from './numbers';
import { byTone } from './sources';
import type { Statement } from './sources';
import type { AppState, EffortScale, SetEntry } from './types';
import { effortLabel, fmtCount, fmtNumber } from './units';
import { PERIOD_DAYS, workingSets } from './volume';

// How close to failure the working sets end. Most sets carry no effort: what
// they are taken to have been is a setting, and everything said here says how
// much of it rests on that.

const DAY = 86_400_000;
/** More reps left than this on average is far from failure. The app's own line: the studies found a slope, not a threshold. */
export const FAR_REPS = 4;
/** This share of all sets taken to failure is a lot of it. The app's own line as well. */
export const MUCH_FAILURE = 1 / 3;
/** With fewer than this share of the sets typed in, the average is mostly the assumption, and is said to be. */
export const MOSTLY_LOGGED = 0.5;
/** A lift needs this many sets in four weeks before a share of them means anything. */
export const LIFT_MIN_SETS = 4;

/** What a set counts as: the effort typed in, or the one assumed for sets without. */
export const effortOf = (set: Pick<SetEntry, 'rpe'>, assumed: number) => set.rpe ?? assumed;
/** RPE 10: not another rep. */
export const toFailure = (set: Pick<SetEntry, 'rpe'>) => set.rpe !== null && set.rpe >= 10;

export interface LiftEffort {
  exerciseId: string;
  name: string;
  sets: number;
  failure: number;
}

export interface Effort {
  /** Working sets of the last four weeks, how many had an effort typed in, and how many went to failure. */
  sets: number;
  logged: number;
  failure: number;
  /** The average effort in RPE, sets without one counted as `assumed`. */
  average: number;
  assumed: number;
  /** The lifts that go to failure most, by share of their sets. */
  lifts: LiftEffort[];
}

/** Null without a set in the last four weeks. */
export function effort(state: Pick<AppState, 'workouts' | 'settings'>, now = Date.now()): Effort | null {
  const assumed = state.settings.assumedRpe;
  const sets = workingSets(state.workouts, now - PERIOD_DAYS * DAY, now + DAY);
  if (sets.length === 0) return null;
  const lifts = new Map<string, LiftEffort>();
  for (const { entry, set } of sets) {
    if (!entry.exerciseId) continue;
    const lift = lifts.get(entry.exerciseId) ?? { exerciseId: entry.exerciseId, name: entry.exerciseName, sets: 0, failure: 0 };
    lift.sets++;
    if (toFailure(set)) lift.failure++;
    lifts.set(entry.exerciseId, lift);
  }
  return {
    sets: sets.length,
    logged: sets.filter(({ set }) => set.rpe !== null).length,
    failure: sets.filter(({ set }) => toFailure(set)).length,
    average: mean(sets.map(({ set }) => effortOf(set, assumed))),
    assumed,
    lifts: [...lifts.values()]
      .filter((lift) => lift.sets >= LIFT_MIN_SETS && lift.failure > 0)
      .sort((a, b) => b.failure / b.sets - a.failure / a.sets || b.failure - a.failure),
  };
}

/** How many sets went to failure in each of the last `weeks` calendar weeks, oldest first. */
export function weeklyFailure(state: Pick<AppState, 'workouts'>, now = Date.now(), weeks = 12): { start: number; value: number }[] {
  const starts = weekStarts(now, weeks);
  const counts = new Map(starts.map((start) => [start, 0]));
  for (const { time, set } of workingSets(state.workouts, starts[0])) {
    const start = weekStart(time);
    if (toFailure(set) && counts.has(start)) counts.set(start, counts.get(start)! + 1);
  }
  return starts.map((start) => ({ start, value: counts.get(start)! }));
}

/** What the effort says, in the scale the person reads it in. */
export function effortStatements(found: Effort | null, scale: EffortScale): Statement[] {
  if (!found) {
    return [{
      id: 'effort', tone: 'info', evidence: 'solid', sources: [],
      title: 'No sets in the last four weeks', text: 'Effort is read over the last four weeks, and there are no finished sets in them.',
    }];
  }
  const left = 10 - found.average;
  const assumption = found.logged === found.sets ? ''
    : ` ${found.logged === 0 ? 'None' : found.logged} of the ${found.sets} sets ${found.logged === 1 ? 'has' : 'have'} an effort typed in; the rest count as ${effortLabel(scale, found.assumed)}.`;
  const said: Statement[] = [];
  const average = `Over the last four weeks your sets ended with about ${fmtNumber(left, 1)} ${fmtNumber(left, 1) === '1' ? 'rep' : 'reps'} left on average.`;
  const guessed = found.logged < found.sets * MOSTLY_LOGGED;
  const studies = 'Pooled studies found that muscles grow more the closer sets end to failure, while strength comes about equally over a wide range.';
  if (found.logged === 0) {
    said.push({
      id: 'effort', tone: 'info', evidence: 'solid', sources: ['robinson2024'],
      title: 'No effort typed in',
      text: `All ${found.sets} sets of the last four weeks count as ${effortLabel(scale, found.assumed)}, which is the assumption and says nothing about you. ${studies}`,
    });
  } else if (left > FAR_REPS) {
    said.push({
      id: 'effort', tone: 'watch', evidence: 'solid', sources: ['robinson2024', 'halperin2022'],
      title: 'Sets end far from failure',
      text: `${average}${assumption} ${studies} There is no sharp line; more than ${FAR_REPS} is where the app draws it.`,
    });
  } else {
    said.push({
      id: 'effort', tone: guessed ? 'info' : 'ok', evidence: 'solid', sources: ['robinson2024', 'halperin2022'],
      title: guessed ? `Close to failure, if the other sets are ${effortLabel(scale, found.assumed)}` : 'Sets end close to failure',
      text: `${average}${assumption} ${studies} People tend to have about one rep more in them than they think.`,
    });
  }
  const share = found.failure / found.sets;
  const cost = 'Stopping a rep or two short grew the thighs as much in 18 trained people, with less fatigue, and in ten men sets to failure took a day or two longer to recover from.';
  if (share >= MUCH_FAILURE) {
    said.push({
      id: 'failure', tone: 'watch', evidence: 'thin', sources: ['refalo2024', 'moran2017'],
      title: 'Many sets go to failure',
      text: `${found.failure} of ${found.sets} did. ${cost} Both studies are small.`,
    });
  } else if (found.failure > 0) {
    said.push({
      id: 'failure', tone: 'ok', evidence: 'thin', sources: ['refalo2024', 'moran2017'],
      title: `${fmtCount(found.failure, 'set')} went to failure`,
      text: `That is ${fmtNumber(share * 100, 0)}% of ${found.sets}. ${cost} Both studies are small.`,
    });
  }
  return byTone(said);
}
