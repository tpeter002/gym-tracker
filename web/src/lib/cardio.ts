import { weekStart, weekStarts } from './calendar';
import { compare, sum } from './numbers';
import { againstForm, chanceVerdict, sessionForms } from './recovery';
import type { Pattern } from './recovery';
import type { Statement } from './sources';
import { ACTIVITY_KINDS } from './types';
import type { Activity, ActivityKind, AppState, Workout } from './types';
import { fmtCount, fmtNumber } from './units';
import { PERIOD_DAYS } from './volume';

// Runs, rides and swims beside the lifting: enough of them for health, and
// whether they get in the way.

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** What the World Health Organization advises adults a week: minutes at moderate effort, a vigorous one counting double. */
export const WHO_MINUTES = 150;
export const WHO_TOP = 300;
/** Closer together than this, cardio and lifting count as one session (Schumann 2022). */
export const APART_HOURS = 3;
/** Lifting is compared by whether there was cardio in this many hours before it. */
export const BEFORE_HOURS = 24;

export const KIND_TITLES: Record<ActivityKind, string> = {
  run: 'Running', ride: 'Cycling', swim: 'Swimming', walk: 'Walking', row: 'Rowing', other: 'Other cardio',
};
export const activityTitle = ({ kind, indoor }: Activity) =>
  (indoor && kind === 'run' ? 'Treadmill run' : indoor && kind === 'ride' ? 'Indoor ride' : KIND_TITLES[kind]);

/**
 * Minutes the way the guideline counts them: a vigorous one is worth two. From
 * the watch's own count where it has one, otherwise the whole length as moderate.
 */
export const guidelineMinutes = ({ moderateMinutes, vigorousMinutes, seconds }: Activity) =>
  (moderateMinutes === null && vigorousMinutes === null ? seconds / 60 : (moderateMinutes ?? 0) + 2 * (vigorousMinutes ?? 0));

const lately = (activities: readonly Activity[], now: number) =>
  activities.filter((activity) => activity.startedAt >= now - PERIOD_DAYS * DAY && activity.startedAt <= now + DAY);

export interface KindTotal {
  kind: ActivityKind;
  count: number;
  seconds: number;
  /** Null when none of them has a distance. */
  meters: number | null;
}

/** The last four weeks by kind, most time first. */
export function kindTotals(activities: readonly Activity[], now = Date.now()): KindTotal[] {
  const recent = lately(activities, now);
  return ACTIVITY_KINDS.flatMap((kind) => {
    const own = recent.filter((activity) => activity.kind === kind);
    const distances = own.flatMap(({ meters }) => (meters === null ? [] : [meters]));
    return own.length === 0 ? [] : [{
      kind, count: own.length, seconds: sum(own.map((activity) => activity.seconds)), meters: distances.length > 0 ? sum(distances) : null,
    }];
  }).sort((a, b) => b.seconds - a.seconds);
}

/** Guideline minutes in each of the last `weeks` calendar weeks, oldest first. */
export function weeklyMinutes(activities: readonly Activity[], now = Date.now(), weeks = 12): { start: number; value: number }[] {
  const starts = weekStarts(now, weeks);
  const totals = new Map(starts.map((start) => [start, 0]));
  for (const activity of activities) {
    const start = weekStart(activity.startedAt);
    if (totals.has(start)) totals.set(start, totals.get(start)! + guidelineMinutes(activity));
  }
  return starts.map((start) => ({ start, value: totals.get(start)! }));
}

/** Whether less than APART_HOURS lie between an activity and a workout, whichever came first. */
export const isTogether = (activity: Activity, workout: Workout) =>
  activity.startedAt + activity.seconds * 1000 > workout.startedAt - APART_HOURS * HOUR
  && activity.startedAt < (workout.endedAt ?? workout.startedAt) + APART_HOURS * HOUR;

export function cardioStatements(state: Pick<AppState, 'activities' | 'workouts'>, now = Date.now()): Statement[] {
  const recent = lately(state.activities, now);
  if (recent.length === 0) {
    return [{
      id: 'cardio', tone: 'info', evidence: 'solid', sources: ['who2020'],
      title: 'No cardio recorded in the last four weeks',
      text: `Only what the watch recorded as an activity is seen here. For health, the WHO advises ${WHO_MINUTES} to ${WHO_TOP} minutes a week at moderate effort, beside lifting.`,
    }];
  }
  const minutes = sum(recent.map(guidelineMinutes)) / (PERIOD_DAYS / 7);
  const amount = `The watch recorded about ${fmtNumber(minutes, 0)} minutes a week over the last four, a vigorous minute counted as two. ` +
    `The WHO advises adults ${WHO_MINUTES} to ${WHO_TOP}, with muscle-strengthening beside them. This is about health, not lifting, and activity that wasn't recorded is missing from it.`;
  const said: Statement[] = [minutes < WHO_MINUTES ? {
    id: 'cardio', tone: 'watch', evidence: 'solid', sources: ['who2020', 'momma2022'],
    title: 'Less cardio than advised for health',
    text: `${amount} In 16 long-running studies, people who did both had a lower risk of dying than those who did neither.`,
  } : {
    id: 'cardio', tone: 'ok', evidence: 'solid', sources: ['who2020', 'momma2022'], title: 'Enough cardio for health', text: amount,
  }];

  const lifted = state.workouts.filter((workout) => workout.endedAt !== null);
  const together = recent.filter((activity) => lifted.some((workout) => isTogether(activity, workout))).length;
  said.push({
    id: 'together', tone: 'ok', evidence: 'solid', sources: ['schumann2022', 'huiberts2024'],
    title: 'Cardio does not cost you muscle',
    text: `${together === 0 ? 'None' : together} of ${fmtCount(recent.length, 'activity', 'activities')} came within ${APART_HOURS} hours of lifting. Across 43 studies cardio beside lifting took nothing ` +
      'from muscle size or maximal strength; only explosive strength grew less, mostly when both were done in one session. ' +
      'A later pooling of 59 found leg strength growing somewhat less in men, not in women.',
  });
  return said;
}

/** Lifting with cardio in the day before it against lifting without, in the person's own log. */
export function cardioPattern(state: Pick<AppState, 'activities' | 'workouts'>): Pattern | null {
  if (state.activities.length === 0) return null;
  // Before the first activity held nobody knows whether there was cardio.
  const since = Math.min(...state.activities.map((activity) => activity.startedAt)) + BEFORE_HOURS * HOUR;
  const [after, without]: number[][] = [[], []];
  for (const session of sessionForms(state.workouts)) {
    if (session.startedAt < since) continue;
    const had = state.activities.some((activity) => {
      const ended = activity.startedAt + activity.seconds * 1000;
      return activity.startedAt < session.startedAt && ended > session.startedAt - BEFORE_HOURS * HOUR;
    });
    (had ? after : without).push(session.form);
  }
  const found = compare(after, without);
  const title = 'Lifting the day after cardio';
  if (!found) {
    return {
      id: 'cardioAndLifts', title, state: 'few', sources: ['schumann2022'],
      text: `This sets sessions with cardio in the ${BEFORE_HOURS} hours before them against the others, and needs 5 of each with lifts done at least twice before. ` +
        `There are ${after.length} and ${without.length} so far.`,
    };
  }
  return {
    id: 'cardioAndLifts', title, state: found.clear ? 'clear' : 'unclear', sources: ['schumann2022', 'daza2018'],
    text: `With cardio in the ${BEFORE_HOURS} hours before (${fmtCount(found.first.count, 'session')}) your top sets ran ${againstForm(found.first.mean)} your recent form; ` +
      `without it (${fmtCount(found.second.count, 'session')}), ${againstForm(found.second.mean)} it. ${chanceVerdict(found, 'points')}`,
  };
}
