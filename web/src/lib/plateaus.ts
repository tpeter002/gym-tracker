import { guidelineMinutes } from './cardio';
import { dayIndex, dayOf } from './days';
import { toFailure } from './effort';
import { compare, mean, sum } from './numbers';
import { stalled } from './progress';
import { fmtSleep } from './recovery';
import type { SourceId, Statement } from './sources';
import { muscleTitle } from './types';
import type { AppState, Exercise, Reading } from './types';
import { fmtCount, fmtDate, fmtList, fmtNumber, fromKg } from './units';
import { COUNTED, fractional, setsPerMuscle, workingSets } from './volume';
import type { CountedMuscle } from './volume';

// Why has a lift stopped? For every lift that has stood still (progress.ts),
// what else was different since its last step up, against the stretch of the
// same length before it. It shows what changed together with the standstill.
// What caused it, a log cannot tell.

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** The stretch before is as long as the standstill, but no longer than this: training of half a year ago explains little. */
export const COMPARE_DAYS = 84;
/** Work counts as changed when it differs by at least this share… */
export const WORK_CHANGED = 0.25;
/** …and body weight by this one. All of these limits are the app's own. */
export const WEIGHT_CHANGED = 0.01;
/** The share of sets to failure counts as changed from this many points on. */
export const FAILURE_CHANGED = 0.25;
/** Cardio counts as changed from this many minutes a week on. */
export const CARDIO_CHANGED = 45;
/** Sleep counts as changed from this many seconds a night on, if chance alone doesn't explain it. */
export const SLEEP_CHANGED = 20 * 60;

/** Fewer sets of a lift a week than this are little to get stronger on, whatever changed. */
export const FEW_LIFT_SETS = 2;

export type FactorId = 'sets' | 'sessions' | 'muscle' | 'failure' | 'sleep' | 'hrv' | 'weight' | 'cardio';

export interface Factor {
  id: FactorId;
  label: string;
  before: string;
  since: string;
  change: 'less' | 'more' | 'same';
  /** Whether this change is one the research ties to slower progress. */
  suspect: boolean;
  /** What the research says about this change; empty when there was none. */
  note: string;
  thin: boolean;
  sources: SourceId[];
}

export interface Plateau {
  exercise: Exercise;
  sessions: number;
  /** When the last step up was. */
  since: number;
  /** How many days of the time before it is set against. */
  compared: number;
  /** Sets of it a week since then. */
  weeklySets: number;
  factors: Factor[];
}

/** What a change of each kind goes with: when there is less of it, and when there is more. */
const NOTES: Record<FactorId, Partial<Record<'less' | 'more', { text: string; suspect: boolean; thin?: boolean; sources: SourceId[] }>>> = {
  sets: {
    less: { text: 'Across 67 studies strength rose with weekly sets, each added one bringing less than the last.', suspect: true, sources: ['pelland2026'] },
    more: { text: 'More of it did not move it. For strength the gain from each added set shrinks quickly.', suspect: false, sources: ['pelland2026'] },
  },
  sessions: {
    less: { text: 'How often a lift is trained matters for strength, more than it does for size.', suspect: true, sources: ['pelland2026'] },
    more: { text: 'Training it more often did not move it, though across the studies it helps strength.', suspect: false, sources: ['pelland2026'] },
  },
  muscle: {
    less: { text: 'Fewer sets for the muscle mean slower growth of it, and in time less to lift with.', suspect: true, sources: ['pelland2026', 'schoenfeld2017'] },
    more: { text: 'The muscle got more work, so too little of it is not the likely reason.', suspect: false, sources: ['pelland2026'] },
  },
  failure: {
    less: { text: 'Strength came about equally however close sets went to failure, so this is not a likely reason.', suspect: false, sources: ['robinson2024'] },
    more: { text: 'Going to failure adds nothing to strength in the pooled studies and takes longer to recover from.', suspect: true, thin: true, sources: ['robinson2024', 'moran2017'] },
  },
  sleep: {
    less: { text: 'Short nights in a row cost strength, most of all on lifts that use many joints.', suspect: true, sources: ['knowles2018'] },
    more: { text: 'Sleep got longer, so it is not the likely reason.', suspect: false, sources: ['knowles2018'] },
  },
  hrv: {
    less: { text: 'Lower HRV went with fatigue in small studies of other athletes; nobody has tested it in lifters.', suspect: true, thin: true, sources: ['plews2013', 'flatt2017'] },
    more: { text: 'HRV rose, which does not point to fatigue.', suspect: false, thin: true, sources: ['plews2013'] },
  },
  weight: {
    less: { text: 'In trials losing weight held back muscle, though not strength.', suspect: true, sources: ['murphy2022'] },
    more: { text: 'Body weight went up, so eating too little is not the likely reason.', suspect: false, sources: ['murphy2022'] },
  },
  cardio: {
    less: { text: 'There was less cardio, so it is not the likely reason.', suspect: false, sources: ['schumann2022'] },
    more: { text: 'Cardio beside lifting took nothing from maximal strength in 43 studies; a later pooling of 59 found leg strength growing a little less in men.', suspect: true, sources: ['schumann2022', 'huiberts2024'] },
  },
};

function factor(id: FactorId, label: string, before: string, since: string, change: Factor['change']): Factor {
  const note = change === 'same' ? undefined : NOTES[id][change];
  return { id, label, before, since, change, suspect: note?.suspect ?? false, note: note?.text ?? '', thin: note?.thin ?? false, sources: note?.sources ?? [] };
}

/** Less, more or the same, where a change has to be both a share of what was and an amount worth the name. */
const workChange = (before: number, since: number, least: number): Factor['change'] =>
  (Math.abs(since - before) < least || Math.abs(since - before) < WORK_CHANGED * Math.max(before, since) ? 'same' : since < before ? 'less' : 'more');

function plateau(state: AppState, exercise: Exercise, stall: { sessions: number; since: number }, now: number): Plateau {
  // The session of the last step up belongs to the time before: what came before it made it.
  const turn = stall.since + 1;
  const length = Math.min(COMPARE_DAYS * DAY, now - turn);
  const start = turn - length;
  const factors: Factor[] = [];
  const weeksBefore = length / WEEK;
  const weeksSince = (now - turn) / WEEK;
  const perWeek = (value: number) => `${fmtNumber(value, 1)} a week`;

  const finished = state.workouts.filter((workout) => workout.endedAt !== null);
  const weeklySets = workingSets(finished, turn, now + DAY).filter(({ entry }) => entry.exerciseId === exercise.id).length / weeksSince;
  const logged = Math.min(...finished.map((workout) => workout.startedAt)) <= start + WEEK;
  if (logged) {
    const before = workingSets(finished, start, turn);
    const since = workingSets(finished, turn, now + DAY);
    const own = (sets: typeof before) => sets.filter(({ entry }) => entry.exerciseId === exercise.id);
    const rows: [FactorId, string, number, number, number][] = [
      ['sets', 'Sets of it', own(before).length / weeksBefore, own(since).length / weeksSince, 1],
      ['sessions', 'Sessions with it', new Set(own(before).map((set) => set.workoutId)).size / weeksBefore, new Set(own(since).map((set) => set.workoutId)).size / weeksSince, 0.3],
    ];
    if ((COUNTED as readonly string[]).includes(exercise.muscle)) {
      const muscle = exercise.muscle as CountedMuscle;
      const total = (sets: typeof before) => fractional(setsPerMuscle(sets, state.exercises)[muscle]);
      rows.push(['muscle', `All sets for ${muscleTitle(muscle).toLowerCase()}`, total(before) / weeksBefore, total(since) / weeksSince, 2]);
    }
    for (const [id, label, then, lately, least] of rows) factors.push(factor(id, label, perWeek(then), perWeek(lately), workChange(then, lately, least)));

    const failing = (sets: typeof before) => own(sets).filter(({ set }) => toFailure(set)).length / own(sets).length;
    if (own(before).length > 0 && own(since).length > 0) {
      const [then, lately] = [failing(before), failing(since)];
      const percent = (share: number) => `${fmtNumber(share * 100, 0)}% of sets`;
      if (then > 0 || lately > 0) {
        factors.push(factor('failure', 'To failure', percent(then), percent(lately),
          Math.abs(lately - then) < FAILURE_CHANGED ? 'same' : lately < then ? 'less' : 'more'));
      }
    }
  }

  const nights = (read: (reading: Reading) => number | null, from: number, to: number) => state.readings.flatMap((reading) => {
    const value = read(reading);
    const day = dayIndex(reading.id);
    return value !== null && day > dayOf(from) && day <= dayOf(to) ? [value] : [];
  });
  const sleep = compare(nights((reading) => reading.sleepSeconds, turn, now), nights((reading) => reading.sleepSeconds, start, turn));
  if (sleep) {
    factors.push(factor('sleep', 'Sleep a night', fmtSleep(sleep.second.mean), fmtSleep(sleep.first.mean),
      !sleep.clear || Math.abs(sleep.difference) < SLEEP_CHANGED ? 'same' : sleep.difference < 0 ? 'less' : 'more'));
  }
  const lnHrv = (reading: Reading) => (reading.hrv === null ? null : Math.log(reading.hrv));
  const hrv = compare(nights(lnHrv, turn, now), nights(lnHrv, start, turn));
  if (hrv) {
    const ms = (ln: number) => `${fmtNumber(Math.exp(ln), 0)} ms`;
    factors.push(factor('hrv', 'Overnight HRV', ms(hrv.second.mean), ms(hrv.first.mean), !hrv.clear ? 'same' : hrv.difference < 0 ? 'less' : 'more'));
  }

  const weighed = (from: number, to: number) => state.bodyWeights.filter((entry) => entry.date >= from && entry.date < to).map((entry) => entry.kg);
  const [heavyBefore, heavySince] = [weighed(start, turn), weighed(turn, now + DAY)];
  if (heavyBefore.length >= 2 && heavySince.length >= 2) {
    const change = mean(heavySince) / mean(heavyBefore) - 1;
    const text = (kg: number) => `${fmtNumber(fromKg(state.settings.unit, kg), 1)} ${state.settings.unit}`;
    factors.push(factor('weight', 'Body weight', text(mean(heavyBefore)), text(mean(heavySince)), Math.abs(change) < WEIGHT_CHANGED ? 'same' : change < 0 ? 'less' : 'more'));
  }

  // Without an activity from before the turn nobody knows whether there were none or the watch wasn't there yet.
  if (state.activities.some((activity) => activity.startedAt < turn)) {
    const minutes = (from: number, to: number) => sum(state.activities.filter((activity) => activity.startedAt >= from && activity.startedAt < to).map(guidelineMinutes));
    const [then, lately] = [minutes(start, turn) / weeksBefore, minutes(turn, now + DAY) / weeksSince];
    const text = (value: number) => `${fmtNumber(value, 0)} min a week`;
    factors.push(factor('cardio', 'Cardio', text(then), text(lately), Math.abs(lately - then) < CARDIO_CHANGED ? 'same' : lately < then ? 'less' : 'more'));
  }
  return { exercise, sessions: stall.sessions, since: stall.since, compared: Math.round(length / DAY), weeklySets, factors };
}

/** Every lift that has stopped going up, the longest standing still first. */
export function plateaus(state: AppState, now = Date.now()): Plateau[] {
  return state.exercises
    .flatMap((exercise) => {
      const stall = stalled(state.workouts, exercise.id, now);
      return stall ? [plateau(state, exercise, stall, now)] : [];
    })
    .sort((a, b) => a.since - b.since);
}

const SUSPECTS: Record<FactorId, string> = {
  sets: 'fewer sets of it', sessions: 'fewer sessions with it', muscle: 'less work for the muscle', failure: 'more sets to failure',
  sleep: 'shorter nights', hrv: 'lower HRV', weight: 'less body weight', cardio: 'more cardio',
};

/** What stands out for one lift, in a line. */
export function plateauSummary({ factors, since, sessions, weeklySets }: Plateau): string {
  const began = `No step up in ${sessions} sessions, since ${fmtDate(since)}.`;
  const suspects = factors.filter((item) => item.suspect).map((item) => SUSPECTS[item.id]);
  if (suspects.length > 0) return `${began} What changed since: ${fmtList(suspects)}.`;
  if (factors.length === 0) return `${began} The log doesn't reach far enough back to compare.`;
  return `${began} Nothing compared here changed for the worse.${weeklySets < FEW_LIFT_SETS ? ` It gets few sets, though: ${fmtNumber(weeklySets, 1)} a week.` : ''}`;
}

export function plateauStatements(found: readonly Plateau[]): Statement[] {
  const background = 'Slower gains are what long training looks like: the strength of 14,690 people training once a week flattened within a year or two, ' +
    'and among 1,271 male powerlifters the strongest improved half as fast as the weakest.';
  if (found.length === 0) {
    return [{
      id: 'plateaus', tone: 'ok', evidence: 'solid', sources: ['steele2023', 'latella2020'],
      title: 'No lift has stopped going up', text: `A lift counts as stopped after six sessions over four weeks or more without a better set. ${background}`,
    }];
  }
  const names = found.slice(0, 3).map(({ exercise }) => exercise.name);
  const rest = found.length - names.length;
  return [{
    id: 'plateaus', tone: 'watch', evidence: 'solid', sources: ['steele2023', 'latella2020', 'pelland2026'],
    title: `${fmtCount(found.length, 'lift has', 'lifts have')} stopped going up`,
    text: `${fmtList(rest > 0 ? [...names, `${rest} more`] : names)}. ${background} What the studies tie to further strength are more weekly sets and training the lift more often, both with shrinking returns.`,
  }];
}
