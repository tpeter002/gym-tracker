import { dayFromIndex, dayId, dayIndex } from './days';
import { within } from './numbers';
import type { Activity, ActivityKind, AppState } from './types';

// The runs, rides and swims a Garmin watch recorded, as the analyzer passes
// them on (see readings.ts for the fetching, cardio.ts for what they mean).

/** Activities older than this are let go of, like the readings. */
export const KEEP_ACTIVITY_DAYS = 400;

// Garmin has over a hundred names for what one can do ("treadmill_running", "lap_swimming"); a word in them tells the kind.
// What is not endurance work is left out: lifting is in the log already, and yoga or a dive is neither.
const NOT_CARDIO = /strength|yoga|pilates|breath|meditat|stretch|mobility|flexib|transition|motor|driving|flying|fishing|hunting|sailing|gaming|esport|golf|diving|shooting|archery|boulder|(rock|indoor)_climbing/;
const KIND_WORDS: [ActivityKind, RegExp][] = [
  ['swim', /swim/],
  ['row', /rowing/],
  ['ride', /cycl|bik|ride|spin/],
  ['walk', /walk|hik|rucking/],
  ['run', /run|treadmill/],
];
const INDOOR = /treadmill|indoor|virtual|lap_swim|spin/;

/** What an activity counts as here; null for what isn't endurance work. */
export function activityKind(type: string): ActivityKind | null {
  if (type === '' || NOT_CARDIO.test(type)) return null;
  return KIND_WORDS.find(([, word]) => word.test(type))?.[0] ?? 'other';
}

/** One activity from the analyzer's answer, checked on the way in; null when it isn't one, or none that counts here. */
export function readActivity(raw: unknown): Activity | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const type = typeof item.type === 'string' ? item.type : '';
  const kind = activityKind(type);
  const startedAt = within(item.started_at, 1e12, 1e13);
  const seconds = within(item.seconds, 60, 7 * 86_400);
  if (typeof item.id !== 'string' || !item.id || typeof item.date !== 'string' || Number.isNaN(dayIndex(item.date))) return null;
  if (kind === null || startedAt === null || seconds === null) return null;
  return {
    id: item.id.slice(0, 40),
    day: item.date,
    startedAt,
    kind,
    indoor: INDOOR.test(type),
    seconds,
    meters: within(item.meters, 1, 2e6),
    averageHR: within(item.average_hr, 25, 250),
    moderateMinutes: within(item.moderate_minutes, 0, 10_080),
    vigorousMinutes: within(item.vigorous_minutes, 0, 10_080),
  };
}

const same = (a: Activity, b: Activity) => (Object.keys(a) as (keyof Activity)[]).every((name) => a[name] === b[name]);

/**
 * Takes fetched activities into the state. From the day `since` on, `found` is
 * all there is, so one held that is no longer among them was deleted at Garmin
 * and goes; null when the list may be incomplete.
 */
export function mergeActivities(state: AppState, found: readonly Activity[], since: string | null, now = Date.now()): void {
  const held = new Map(state.activities.map((activity) => [activity.id, activity]));
  const next = new Map(found.map((activity) => {
    const before = held.get(activity.id);
    return [activity.id, before && same(before, activity) ? before : activity];
  }));
  const oldest = dayFromIndex(dayIndex(dayId(now)) - KEEP_ACTIVITY_DAYS);
  for (const activity of state.activities) {
    if (!next.has(activity.id) && (since === null || activity.day < since)) next.set(activity.id, activity);
  }
  const kept = [...next.values()].filter((activity) => activity.day >= oldest).sort((a, b) => a.startedAt - b.startedAt);
  // Left alone when nothing differs, so that nothing is written.
  if (kept.length !== state.activities.length || kept.some((activity, index) => activity !== state.activities[index])) state.activities = kept;
}
