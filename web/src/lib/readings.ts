import { hasAnalyzer, postToAnalyzer } from './analyzer';
import { signal } from './signal';
import { getState, update } from './store';
import type { AppState, Reading } from './types';
import { toDateInputValue } from './units';

// What a Garmin watch measured — sleep, overnight HRV, resting heart rate —
// fetched through the analyzer (Garmin does not answer web pages directly; see
// server/readings.py) and kept as one record a day. What the numbers mean is
// worked out in recovery.ts.

const DAY = 86_400_000;
/** How far back the first fetch goes. */
export const FIRST_FETCH_DAYS = 120;
/** A night's numbers can arrive, or be corrected, a day or two late: these days are asked for again each time. */
export const OVERLAP_DAYS = 3;
/**
 * The app fetches by itself when it comes to the front, until last night's
 * sleep is in — then not before tomorrow — and not more often than this.
 * Garmin limits how often it may be asked; the analyzer has a ceiling as well.
 */
export const FETCH_EVERY = 4 * 3_600_000;
/** After a refusal it waits this long before trying by itself again. */
export const RETRY_AFTER = 3_600_000;
/** Readings older than this are let go of; nothing looks further back. */
export const KEEP_DAYS = 400;

const DAY_ID = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The calendar day a moment falls on, where the device is: "2026-12-01". */
export const dayId = (time: number): string => toDateInputValue(time);

/** Days counted from a fixed start, so that days can be subtracted; NaN for anything that isn't a day. */
export function dayIndex(id: string): number {
  const match = DAY_ID.exec(id);
  if (!match) return NaN;
  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  // 2026-02-30 and 2026-13-01 are not days, though Date would make one of each.
  const made = new Date(time);
  return made.getUTCMonth() === month - 1 && made.getUTCDate() === day ? Math.round(time / DAY) : NaN;
}

export const dayFromIndex = (index: number): string => new Date(index * DAY).toISOString().slice(0, 10);

/** Noon of a day, for charts and for writing the date out. */
export const dayTime = (id: string): number => {
  const [year, month, day] = id.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
};

/** Whether a fetch is on its way. */
export const fetching = signal(false);
/** Why the last fetch brought nothing, or less than everything; null when it went well. */
export const readingsProblem = signal<string | null>(null);

const within = (value: unknown, low: number, high: number): number | null =>
  (typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high ? value : null);

/** One day from the analyzer's answer, checked on the way in; null when it isn't one or holds nothing. */
export function readReading(raw: unknown): Reading | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.date !== 'string' || Number.isNaN(dayIndex(item.date))) return null;
  const status = typeof item.hrv_status === 'string' ? item.hrv_status.trim().toLowerCase().slice(0, 40) : '';
  const reading: Reading = {
    id: item.date,
    hrv: within(item.hrv, 5, 300),
    hrvStatus: status || null,
    sleepSeconds: within(item.sleep_seconds, 3600, 86_400),
    sleepScore: within(item.sleep_score, 0, 100),
    restingHR: within(item.resting_hr, 25, 150),
    stress: within(item.stress, 1, 100),
    batteryHigh: within(item.battery_high, 0, 100),
    batteryLow: within(item.battery_low, 0, 100),
  };
  const { id: _id, hrvStatus: _status, ...numbers } = reading;
  return Object.values(numbers).some((value) => value !== null) ? reading : null;
}

const same = (a: Reading, b: Reading) =>
  (Object.keys(a) as (keyof Reading)[]).every((name) => a[name] === b[name]);

/**
 * Takes fetched days into the state: a day fetched again replaces the one
 * held, and what has grown too old is dropped. Returns how many days are new
 * or changed.
 */
export function mergeReadings(state: AppState, found: readonly Reading[], now = Date.now()): number {
  const held = new Map(state.readings.map((reading) => [reading.id, reading]));
  let changed = 0;
  for (const reading of found) {
    const before = held.get(reading.id);
    if (before && same(before, reading)) continue;
    held.set(reading.id, reading);
    changed++;
  }
  const oldest = dayIndex(dayId(now)) - KEEP_DAYS;
  const kept = [...held.values()].filter((reading) => dayIndex(reading.id) >= oldest).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (changed > 0 || kept.length !== state.readings.length) state.readings = kept;
  return changed;
}

/**
 * Which days to ask for: everything recent the first time, afterwards from just
 * before the newest day held — or from `gapFrom`, where a fetch that came back
 * incomplete began.
 */
export function fetchSpan(readings: readonly Reading[], now = Date.now(), gapFrom = ''): { start: string; end: string } {
  const today = dayIndex(dayId(now));
  const earliest = today - (FIRST_FETCH_DAYS - 1);
  const newest = readings.reduce((latest, reading) => Math.max(latest, dayIndex(reading.id)), -Infinity);
  const due = Number.isFinite(newest) ? Math.min(today, newest) - OVERLAP_DAYS : earliest;
  const gap = dayIndex(gapFrom);
  const start = Math.max(earliest, Number.isNaN(gap) ? due : Math.min(due, gap));
  return { start: dayFromIndex(start), end: dayFromIndex(today) };
}

/** Whether last night's sleep has arrived: a watch sends it in the morning, and nothing more is due that day. */
export const lastNightIsIn = (readings: readonly Reading[], now = Date.now()): boolean =>
  readings.some((reading) => reading.id === dayId(now) && reading.sleepSeconds !== null);

const detail = (body: Record<string, unknown> | null, fallback: string) =>
  (typeof body?.detail === 'string' && body.detail ? body.detail : fallback);

/** How many times the analyzer has asked Garmin in the last 24 hours, and where it stops; null until a fetch has said. */
export const garminRequests = signal<{ used: number; limit: number } | null>(null);

const readRequests = (raw: unknown) => {
  const { used, limit } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return typeof used === 'number' && typeof limit === 'number' ? { used, limit } : null;
};

/** When a fetch was last refused (a bad key, Garmin limiting requests); 0 once one has gone through. */
export const refusedAt = signal(0);

/**
 * Fetches the days that are due and keeps them. Resolves to whether Garmin was
 * heard from; what went wrong is in `readingsProblem`. `quiet`: an analyzer
 * out of reach is not worth a word — away from home that is how things are.
 */
export async function fetchReadings(now = Date.now(), quiet = false): Promise<boolean> {
  if (fetching.get()) return false;
  const { settings, readings } = getState();
  fetching.set(true);
  try {
    const key = settings.garminKey.trim();
    const span = fetchSpan(readings, now, settings.readingsGapFrom);
    const answer = await postToAnalyzer('garmin/readings', { ...span, ...(key ? { api_key: key } : {}) });
    if (!answer) {
      if (!quiet) readingsProblem.set(hasAnalyzer(settings.analyzerURL)
        ? "Couldn't reach the analyzer, which is what asks Garmin. The readings are fetched when it is in reach again."
        : 'Fetching readings needs an analyzer. Enter the address of yours under Settings.');
      return false;
    }
    if (answer.status !== 200 || !Array.isArray(answer.body?.days)) {
      refusedAt.set(now);
      readingsProblem.set(detail(answer.body, `The analyzer returned an error (${answer.status}).`));
      return false;
    }
    const found = answer.body.days.map(readReading).filter((reading) => reading !== null);
    const problems = Array.isArray(answer.body.problems) ? answer.body.problems.filter((item) => typeof item === 'string') : [];
    update((draft) => {
      mergeReadings(draft, found, now);
      draft.settings.readingsFetchedAt = now;
      // What is missing now is asked for again next time, however many days have come since.
      draft.settings.readingsGapFrom = problems.length > 0 ? span.start : '';
    });
    garminRequests.set(readRequests(answer.body.requests));
    refusedAt.set(0);
    readingsProblem.set(problems.length > 0 ? `Garmin didn't send everything (${problems.join('; ')}).` : null);
    return true;
  } finally {
    fetching.set(false);
  }
}

/** Whether readings have been set up in this browser: it has a key, or a fetch has worked before (with the analyzer's own). */
export const usesReadings = (state: AppState): boolean =>
  state.settings.garminKey.trim() !== '' || state.settings.readingsFetchedAt > 0;

/** Fetches if readings are set up and the last fetch is old enough — whenever the app comes to the front. */
export async function refreshReadings(now = Date.now()): Promise<void> {
  const state = getState();
  if (!usesReadings(state) || !hasAnalyzer(state.settings.analyzerURL)) return;
  if (lastNightIsIn(state.readings, now) && !state.settings.readingsGapFrom) return;
  if (now - state.settings.readingsFetchedAt < FETCH_EVERY || now - refusedAt.get() < RETRY_AFTER) return;
  await fetchReadings(now, true);
}

/** Lets go of the key and of every reading in this browser. Garmin still has them. */
export function forgetReadings(state: AppState): void {
  state.readings = [];
  state.settings.garminKey = '';
  state.settings.readingsFetchedAt = 0;
  state.settings.readingsGapFrom = '';
}
