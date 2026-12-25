import { mean, median, slope } from './numbers';
import { sessionBests } from './recovery';
import { byTone } from './sources';
import type { Statement } from './sources';
import type { AppState, BodyWeight, Workout } from './types';
import { fmtCount, fmtNumber } from './units';
import { PERIOD_DAYS } from './volume';

// How fast body weight moves, and what strength does meanwhile.

const DAY = 86_400_000;
/** The pace comes from the weigh-ins of the last six weeks… */
export const WEIGHT_DAYS = 42;
/** …if there are at least this many, spread over at least this long: water alone moves a weigh-in by more than a week's change. */
export const MIN_WEIGH_INS = 4;
export const MIN_SPREAD_DAYS = 14;
/** Slower than this a week, either way, is steady. All of these are shares of body weight. */
export const STEADY = 0.001;
/** Losing faster than this: athletes on the slower of two diets lost 0.7% a week and gained lean mass, those at about 1% did not (Garthe 2011). */
export const FAST_LOSS = 0.01;
/** Gaining faster than this: the top of the range a review advises (Iraki 2019). */
export const FAST_GAIN = 0.005;
/** Strength moved when the middle lift moved by more than this. The app's own line. */
export const STRENGTH_MOVED = 0.01;
/** A lift is compared when it was done at least twice in both stretches; it takes three such lifts to speak of strength. */
export const LIFT_MIN_SESSIONS = 2;
export const MIN_LIFTS = 3;

export interface WeightTrend {
  /** Change a week as a share of body weight: −0.005 is half a percent down. */
  rate: number;
  weighIns: number;
}

/** The pace body weight changes at; null when the weigh-ins are too few or too bunched to tell. */
export function weightTrend(weights: readonly BodyWeight[], now = Date.now()): WeightTrend | null {
  const recent = weights.filter((entry) => entry.date >= now - WEIGHT_DAYS * DAY && entry.date <= now + DAY);
  if (recent.length < MIN_WEIGH_INS) return null;
  const times = recent.map((entry) => entry.date);
  if (Math.max(...times) - Math.min(...times) < MIN_SPREAD_DAYS * DAY) return null;
  const perDay = slope(recent.map((entry) => ({ x: entry.date / DAY, y: entry.kg })));
  return perDay === null ? null : { rate: (perDay * 7) / mean(recent.map((entry) => entry.kg)), weighIns: recent.length };
}

export interface StrengthTrend {
  /** The middle one of the lifts' changes: 0.02 is 2% up. */
  change: number;
  lifts: number;
  /** How many of them went up. */
  up: number;
}

/**
 * How strength moved: for every lift done in both the last four weeks and the
 * four before, the middle of its sessions' best sets (by estimated one-rep
 * max) then and now. The middle, not the top: more sessions would find a
 * higher top by luck alone.
 */
export function strengthTrend(workouts: readonly Workout[], now = Date.now()): StrengthTrend | null {
  const split = now - PERIOD_DAYS * DAY;
  const lifts = new Map<string, { before: number[]; after: number[] }>();
  for (const workout of workouts) {
    if (workout.endedAt === null || workout.startedAt < split - PERIOD_DAYS * DAY) continue;
    for (const [exerciseId, best] of sessionBests(workout)) {
      const lift = lifts.get(exerciseId) ?? { before: [], after: [] };
      (workout.startedAt < split ? lift.before : lift.after).push(best);
      lifts.set(exerciseId, lift);
    }
  }
  const changes = [...lifts.values()]
    .filter(({ before, after }) => before.length >= LIFT_MIN_SESSIONS && after.length >= LIFT_MIN_SESSIONS)
    .map(({ before, after }) => median(after) / median(before) - 1);
  return changes.length >= MIN_LIFTS ? { change: median(changes), lifts: changes.length, up: changes.filter((change) => change > 0).length } : null;
}

const percent = (share: number, decimals = 1) => `${fmtNumber(Math.abs(share) * 100, decimals)}%`;

export function weightStatements(state: Pick<AppState, 'bodyWeights' | 'workouts'>, now = Date.now()): Statement[] {
  const said: Statement[] = [];
  const weight = weightTrend(state.bodyWeights, now);
  if (!weight) {
    const recent = state.bodyWeights.filter((entry) => entry.date >= now - WEIGHT_DAYS * DAY).length;
    said.push({
      id: 'weight', tone: 'info', evidence: 'solid', sources: [],
      title: 'More weigh-ins are needed',
      text: `A single weigh-in moves with water and food by more than a week's real change. The pace takes ${MIN_WEIGH_INS} of them, spread over two weeks or more, ` +
        `in the last six; there ${recent === 1 ? 'is' : 'are'} ${recent}.`,
    });
  } else if (weight.rate < -FAST_LOSS) {
    said.push({
      id: 'weight', tone: 'watch', evidence: 'thin', sources: ['garthe2011', 'murphy2022'],
      title: `Losing ${percent(weight.rate)} a week, which is fast`,
      text: 'Of 24 athletes who lifted while losing weight, those losing 0.7% a week gained lean mass; those on the faster diet, about 1%, did not. ' +
        'Across trials, eating too little held back muscle, but not strength.',
    });
  } else if (weight.rate < -STEADY) {
    said.push({
      id: 'weight', tone: 'ok', evidence: 'solid', sources: ['murphy2022', 'garthe2011'],
      title: `Losing ${percent(weight.rate)} a week`,
      text: 'Across trials, lifting while losing weight built less muscle than lifting while not, but strength came just the same. At about this pace, 0.7% a week, ' +
        '13 athletes even gained some lean mass.',
    });
  } else if (weight.rate > FAST_GAIN) {
    said.push({
      id: 'weight', tone: 'watch', evidence: 'thin', sources: ['iraki2019', 'helms2023'],
      title: `Gaining ${percent(weight.rate)} a week, which is fast`,
      text: 'A review for bodybuilders advises 0.25 to 0.5% a week, less for the advanced. Among 17 lifters on different surpluses, gaining faster mostly added fat, not muscle or strength.',
    });
  } else if (weight.rate > STEADY) {
    said.push({
      id: 'weight', tone: 'ok', evidence: 'thin', sources: ['iraki2019', 'helms2023'],
      title: `Gaining ${percent(weight.rate)} a week`,
      text: 'That is not above the 0.25 to 0.5% a week that a review for bodybuilders advises for building muscle without much fat; the advanced do better near the lower end.',
    });
  } else {
    said.push({
      id: 'weight', tone: 'ok', evidence: 'solid', sources: ['murphy2022'],
      title: 'Body weight is steady', text: `It moves by less than ${percent(STEADY)} a week. That is no obstacle to getting stronger.`,
    });
  }

  const strength = strengthTrend(state.workouts, now);
  if (strength) {
    const lifts = `${strength.up} of the ${strength.lifts} lifts done in both the last four weeks and the four before went up; the middle one`;
    const without = ' Pull-ups, dips and the like are left out: the log has only the weight added to the body.';
    const losing = weight !== null && weight.rate < -STEADY;
    if (strength.change < -STRENGTH_MOVED) {
      said.push({
        id: 'strength', tone: 'watch', evidence: 'solid', sources: losing ? ['murphy2022', 'garthe2011'] : [],
        title: `Your lifts are down ${percent(strength.change, 0)}`,
        text: `${lifts} went down by ${percent(strength.change)}, by estimated one-rep max. ` + (losing
          ? 'Losing weight by itself did not cost strength in the trials, so look at how fast it goes, and at sleep and sets.'
          : 'Sleep, weekly sets and time off are the places to look.') + without,
      });
    } else {
      said.push({
        id: 'strength', tone: 'ok', evidence: 'solid', sources: losing ? ['murphy2022'] : [],
        title: strength.change > STRENGTH_MOVED ? `Your lifts are up ${percent(strength.change, 0)}` : 'Your lifts are level',
        text: `${lifts} ${strength.change > STRENGTH_MOVED ? `gained ${percent(strength.change)}` : `moved by ${percent(strength.change)}`}, by estimated one-rep max.` +
          (losing ? ' Losing weight and holding or gaining strength at once is what the trials found, too.' : '') + without,
      });
    }
  }
  return byTone(said);
}

/** Said where there is nothing worth a look. */
export const weighInsNote = (weights: readonly BodyWeight[]) => (weights.length === 0 ? 'Log it to see how it goes with strength' : fmtCount(weights.length, 'weigh-in'));
