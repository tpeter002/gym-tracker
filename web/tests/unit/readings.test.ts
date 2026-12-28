import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBackup, parseBackup, restoreBackup } from '../../src/lib/backup';
import { applyChanges, cloudView, readRemote, SETTINGS_KEY } from '../../src/lib/cloud/records';
import { dayFromIndex, dayId, dayIndex } from '../../src/lib/days';
import {
  fetchReadings, fetchSpan, FETCH_EVERY, FIRST_FETCH_DAYS, forgetReadings, garminRequests, KEEP_DAYS, lastNightIsIn, mergeReadings,
  OVERLAP_DAYS, READINGS_VERSION, readingsProblem, readReading, refreshReadings, refusedAt, RETRY_AFTER, usesReadings,
} from '../../src/lib/readings';
import { getState, replaceState } from '../../src/lib/store';
import { defaultSettings, emptyState, normalizeSettings } from '../../src/lib/types';
import type { Activity, AppState, Reading } from '../../src/lib/types';

// What the watch measured: fetched through the analyzer, checked on the way
// in, kept a day at a time — and kept out of backups and accounts.

const NOW = new Date(2026, 11, 20, 9, 0).getTime(); // 20 December, in the morning

const reading = (id: string, values: Partial<Reading> = {}): Reading => ({
  id, hrv: 60, hrvStatus: 'balanced', sleepSeconds: 27_000, sleepStart: -50, sleepEnd: 420, sleepScore: 80, restingHR: 50, stress: 30, batteryHigh: 90, batteryLow: 20, steps: 8000, ...values,
});

const activity: Activity = {
  id: '7', day: '2026-12-18', startedAt: NOW - 40 * 3_600_000, kind: 'run', indoor: true, seconds: 1800, meters: 5000, averageHR: 140, moderateMinutes: 5, vigorousMinutes: 20,
};

/** What an analyzer says of the activities when there were none. */
const NO_ACTIVITIES = { activities: [], activities_since: '2026-08-23' };

/** A day as the analyzer sends it. */
const sent = (date: string, values: Record<string, unknown> = {}) => ({
  date, hrv: 60, hrv_status: 'BALANCED', sleep_seconds: 27_000, sleep_start: -50, sleep_end: 420, sleep_score: 80, resting_hr: 50, stress: 30, battery_high: 90, battery_low: 20, steps: 8000, ...values,
});

describe('days', () => {
  it('are counted so that they can be subtracted, across months and years', () => {
    expect(dayIndex('2026-12-20') - dayIndex('2026-12-19')).toBe(1);
    expect(dayIndex('2027-01-01') - dayIndex('2026-12-31')).toBe(1);
    expect(dayIndex('2026-03-01') - dayIndex('2026-02-28')).toBe(1);
    expect(dayFromIndex(dayIndex('2026-12-20') - 119)).toBe('2026-08-23');
    expect(dayId(NOW)).toBe('2026-12-20');
  });

  it('are not made out of what is not a day', () => {
    for (const nonsense of ['', '2026-12', '2026-02-30', '2026-13-01', '20261220', 'today', '2026-12-20T08:00']) {
      expect(dayIndex(nonsense)).toBeNaN();
    }
  });
});

describe("a day from the analyzer's answer", () => {
  it('is read into a reading', () => {
    expect(readReading(sent('2026-12-20'))).toEqual(reading('2026-12-20'));
  });

  it('keeps only values that can be true', () => {
    const read = readReading(sent('2026-12-20', { hrv: 0, sleep_seconds: 600, sleep_score: 140, resting_hr: '50', stress: null, battery_high: -1, steps: 0 }));
    expect(read).toEqual(reading('2026-12-20', { hrv: null, sleepSeconds: null, sleepStart: null, sleepEnd: null, sleepScore: null, restingHR: null, stress: null, batteryHigh: null, steps: null }));
  });

  it('has no hours of the night without a night', () => {
    const read = readReading(sent('2026-12-20', { sleep_seconds: null }));
    expect([read!.sleepStart, read!.sleepEnd]).toEqual([null, null]);
    expect(readReading({ date: '2026-12-20', sleep_start: -50, sleep_end: 420 })).toBeNull();
  });

  it('is nothing without a real day, or without any measurement', () => {
    expect(readReading(sent('2026-02-30'))).toBeNull();
    expect(readReading({ hrv: 60 })).toBeNull();
    expect(readReading(null)).toBeNull();
    expect(readReading('2026-12-20')).toBeNull();
    // Garmin's word about an HRV that isn't there is not a measurement.
    expect(readReading({ date: '2026-12-20', hrv_status: 'balanced' })).toBeNull();
  });
});

describe('keeping what was fetched', () => {
  it('adds new days and replaces a day that came again with other values, oldest first', () => {
    const state = emptyState();
    state.readings = [reading('2026-12-18'), reading('2026-12-19', { hrv: 55 })];
    const changed = mergeReadings(state, [reading('2026-12-20'), reading('2026-12-19', { hrv: 58 }), reading('2026-12-17')], NOW);
    expect(changed).toBe(3);
    expect(state.readings.map((item) => [item.id, item.hrv])).toEqual([['2026-12-17', 60], ['2026-12-18', 60], ['2026-12-19', 58], ['2026-12-20', 60]]);
  });

  it('leaves everything as it is when nothing differs, so nothing is written', () => {
    const state = emptyState();
    const held = [reading('2026-12-19'), reading('2026-12-20')];
    state.readings = held;
    expect(mergeReadings(state, [reading('2026-12-20'), reading('2026-12-19')], NOW)).toBe(0);
    expect(state.readings).toBe(held);
  });

  it('lets go of what has grown too old', () => {
    const state = emptyState();
    const today = dayIndex('2026-12-20');
    state.readings = [reading(dayFromIndex(today - KEEP_DAYS - 1)), reading(dayFromIndex(today - KEEP_DAYS))];
    mergeReadings(state, [reading('2026-12-20')], NOW);
    expect(state.readings.map((item) => item.id)).toEqual([dayFromIndex(today - KEEP_DAYS), '2026-12-20']);
  });
});

describe('which days are asked for', () => {
  it('is the last four months the first time', () => {
    expect(FIRST_FETCH_DAYS).toBe(120);
    expect(fetchSpan([], NOW)).toEqual({ start: '2026-08-23', end: '2026-12-20' });
  });

  it('is from a few days before the newest day held afterwards: a night can arrive late', () => {
    expect(OVERLAP_DAYS).toBe(3);
    expect(fetchSpan([reading('2026-12-01'), reading('2026-12-18')], NOW)).toEqual({ start: '2026-12-15', end: '2026-12-20' });
    expect(fetchSpan([reading('2026-12-20')], NOW)).toEqual({ start: '2026-12-17', end: '2026-12-20' });
  });

  it('never reaches further back than the first fetch would, however old the newest day is', () => {
    expect(fetchSpan([reading('2026-01-05')], NOW)).toEqual({ start: '2026-08-23', end: '2026-12-20' });
  });

  it('is not thrown by a day from the future', () => {
    expect(fetchSpan([reading('2027-03-01')], NOW)).toEqual({ start: '2026-12-17', end: '2026-12-20' });
  });

  it('reaches back to where an incomplete fetch began, but no further than a first fetch', () => {
    const held = [reading('2026-12-20')];
    expect(fetchSpan(held, NOW, '2026-10-01').start).toBe('2026-10-01');
    expect(fetchSpan(held, NOW, '2026-01-01').start).toBe('2026-08-23');
    expect(fetchSpan(held, NOW, '2026-12-19').start).toBe('2026-12-17');
    expect(fetchSpan(held, NOW, 'nonsense').start).toBe('2026-12-17');
  });
});

describe('fetching', () => {
  let requests: { url: string; body: Record<string, unknown> }[];
  let answer: () => Response;

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  beforeEach(() => {
    requests = [];
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-19'), sent('2026-12-20', { hrv: 48 })], problems: [] });
    vi.stubGlobal('document', { baseURI: 'http://mac.local:8787/' });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
      return answer();
    }));
    replaceState({ ...emptyState(), settings: { ...defaultSettings(), garminKey: ' key-made-up ' } });
    readingsProblem.set(null);
    refusedAt.set(0);
    garminRequests.set(null);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks the analyzer for the days that are due, with the key, and keeps what comes back', async () => {
    expect(await fetchReadings(NOW)).toBe(true);
    expect(requests).toEqual([{ url: 'http://mac.local:8787/garmin/readings', body: { start: '2026-08-23', end: '2026-12-20', api_key: 'key-made-up' } }]);
    expect(getState().readings.map((item) => [item.id, item.hrv])).toEqual([['2026-12-19', 60], ['2026-12-20', 48]]);
    expect(getState().settings.readingsFetchedAt).toBe(NOW);
    expect(readingsProblem.get()).toBeNull();
  });

  it("sends no key when the browser has none: the analyzer may have its own", async () => {
    replaceState({ ...emptyState(), settings: { ...defaultSettings(), readingsFetchedAt: 1 } });
    await fetchReadings(NOW);
    expect(requests[0].body).toEqual({ start: '2026-08-23', end: '2026-12-20' });
  });

  it('skips what is not a reading in the answer', async () => {
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20'), { date: 'tomorrow', hrv: 60 }, null, sent('2026-12-19', { hrv: 9999, sleep_seconds: null, sleep_score: null, resting_hr: null, stress: null, battery_high: null, battery_low: null, steps: null })], problems: [] });
    await fetchReadings(NOW);
    expect(getState().readings.map((item) => item.id)).toEqual(['2026-12-20']);
  });

  it("says what Garmin left out, and keeps the rest", async () => {
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20', { hrv: null })], problems: ['hrv: Garmin answered 500 (oops).'] });
    expect(await fetchReadings(NOW)).toBe(true);
    expect(readingsProblem.get()).toBe("Garmin didn't send everything (hrv: Garmin answered 500 (oops).).");
    expect(getState().readings).toHaveLength(1);
  });

  it('asks again for the days of a fetch that came back incomplete, until it is whole', async () => {
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20', { sleep_seconds: null, sleep_score: null })], problems: ['sleep: Garmin answered 500 (oops).'] });
    await fetchReadings(NOW);
    expect(getState().settings.readingsGapFrom).toBe('2026-08-23');
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20')], problems: [] });
    await fetchReadings(NOW + 60_000);
    expect(requests[1].body.start).toBe('2026-08-23'); // not just the last few days: the months of sleep are still missing
    expect(getState().settings.readingsGapFrom).toBe('');
    await fetchReadings(NOW + 120_000);
    expect(requests[2].body.start).toBe('2026-12-17');
  });

  it('knows how often Garmin was asked, when the analyzer says', async () => {
    await fetchReadings(NOW);
    expect(garminRequests.get()).toBeNull(); // an analyzer from before it counted
    answer = () => json(200, { ...NO_ACTIVITIES, days: [], problems: [], requests: { used: 7, limit: 30 } });
    await fetchReadings(NOW);
    expect(garminRequests.get()).toEqual({ used: 7, limit: 30 });
  });

  it("passes on the analyzer's words when it refuses, and changes nothing", async () => {
    answer = () => json(401, { detail: "Garmin didn't accept the key." });
    expect(await fetchReadings(NOW)).toBe(false);
    expect(readingsProblem.get()).toBe("Garmin didn't accept the key.");
    expect(getState().readings).toEqual([]);
    expect(getState().settings.readingsFetchedAt).toBe(0);
  });

  it('says so when the analyzer is out of reach', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await fetchReadings(NOW)).toBe(false);
    expect(readingsProblem.get()).toContain("Couldn't reach the analyzer");
  });

  it('keeps quiet about an analyzer out of reach when it was only trying by itself', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await refreshReadings(NOW);
    expect(readingsProblem.get()).toBeNull();
    // And tries again the next time the app comes to the front: nothing was refused.
    expect(refusedAt.get()).toBe(0);
  });

  it('does not take a web page for an answer', async () => {
    answer = () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    expect(await fetchReadings(NOW)).toBe(false);
    expect(getState().settings.readingsFetchedAt).toBe(0);
  });

  it('happens by itself only when set up', async () => {
    replaceState(emptyState()); // no key, never fetched: readings are not in use
    expect(usesReadings(getState())).toBe(false);
    await refreshReadings(NOW);
    expect(requests).toHaveLength(0);
  });

  it('happens by itself every four hours at most while last night is missing', async () => {
    expect(FETCH_EVERY).toBe(4 * 3_600_000);
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-19'), sent('2026-12-20', { sleep_seconds: null })], problems: [] });
    await refreshReadings(NOW);
    expect(requests).toHaveLength(1);
    await refreshReadings(NOW + FETCH_EVERY - 1);
    expect(requests).toHaveLength(1);
    await refreshReadings(NOW + FETCH_EVERY);
    expect(requests).toHaveLength(2);
    // The second time it asks only for the days around the newest it holds.
    expect(requests[1].body).toMatchObject({ start: '2026-12-17', end: '2026-12-20' });
  });

  it('leaves Garmin alone until tomorrow once last night is in', async () => {
    await refreshReadings(NOW);
    expect(lastNightIsIn(getState().readings, NOW)).toBe(true);
    await refreshReadings(NOW + FETCH_EVERY);
    await refreshReadings(NOW + 3 * FETCH_EVERY); // nine in the evening
    expect(requests).toHaveLength(1);
    await refreshReadings(NOW + 24 * 3_600_000);
    expect(requests).toHaveLength(2);
  });

  it('goes on by itself after an incomplete fetch, last night or not', async () => {
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20', { hrv: null })], problems: ['hrv: Garmin answered 500 (oops).'] });
    await refreshReadings(NOW);
    await refreshReadings(NOW + FETCH_EVERY);
    expect(requests).toHaveLength(2);
  });

  const run = { id: '7', date: '2026-12-18', started_at: NOW - 40 * 3_600_000, type: 'treadmill_running', seconds: 1800, meters: 5000, average_hr: 140, moderate_minutes: 5, vigorous_minutes: 20 };

  it('keeps the activities that come along', async () => {
    answer = () => json(200, { days: [sent('2026-12-20')], activities: [run, { ...run, id: '8', type: 'strength_training' }, 'nonsense'], activities_since: '2026-08-23', problems: [] });
    await fetchReadings(NOW);
    expect(getState().activities.map(({ id, kind }) => [id, kind])).toEqual([['7', 'run']]);
    expect(getState().settings.readingsVersion).toBe(READINGS_VERSION);
  });

  it('goes back over everything recent once when the readings are from before the activities', async () => {
    const before = { ...defaultSettings(), garminKey: 'key-made-up', readingsFetchedAt: NOW - 86_400_000 };
    replaceState({ ...emptyState(), readings: [reading('2026-12-19'), reading('2026-12-20')], settings: before });
    await refreshReadings(NOW); // by itself, although last night is in
    expect(requests).toHaveLength(1);
    expect(requests[0].body.start).toBe('2026-08-23');
    await refreshReadings(NOW + FETCH_EVERY);
    expect(requests).toHaveLength(1);
    await fetchReadings(NOW + FETCH_EVERY);
    expect(requests[1].body.start).toBe('2026-12-17');
  });

  it('asks an analyzer that knows no activities for everything once a day at most, and says what is wrong', async () => {
    answer = () => json(200, { days: [sent('2026-12-20')], problems: [] });
    replaceState({ ...emptyState(), readings: [reading('2026-12-20')], settings: { ...defaultSettings(), garminKey: 'key-made-up', readingsFetchedAt: NOW - 86_400_000 } });
    for (let hours = 0; hours < 14; hours++) await refreshReadings(NOW + hours * 3_600_000);
    expect(requests).toHaveLength(1);
    expect(readingsProblem.get()).toContain('older than the app');
    expect(getState().settings.readingsVersion).toBe(0);
  });

  it('takes an analyzer that sends no steps for an older one too, and catches up once it is not', async () => {
    const { steps: _steps, ...without } = sent('2026-12-20');
    answer = () => json(200, { ...NO_ACTIVITIES, days: [without], problems: [] });
    replaceState({ ...emptyState(), readings: [reading('2026-12-20')], settings: { ...defaultSettings(), garminKey: 'key-made-up', readingsFetchedAt: NOW - 86_400_000, readingsVersion: 2 } });
    await refreshReadings(NOW);
    expect(readingsProblem.get()).toContain('leaves out the steps');
    expect(getState().settings.readingsVersion).toBe(2);
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20')], problems: [] });
    await fetchReadings(NOW + 60_000);
    expect(requests[1].body.start).toBe('2026-08-23');
    expect(readingsProblem.get()).toBeNull();
    expect(getState().settings.readingsVersion).toBe(READINGS_VERSION);
  });

  it('waits an hour after a refusal before trying by itself again', async () => {
    answer = () => json(429, { detail: 'Garmin is limiting requests right now; try again in an hour.' });
    await refreshReadings(NOW);
    await refreshReadings(NOW + RETRY_AFTER - 1);
    expect(requests).toHaveLength(1);
    await refreshReadings(NOW + RETRY_AFTER);
    expect(requests).toHaveLength(2);
    // Asked for by hand it goes at once, and a fetch that works ends the wait.
    answer = () => json(200, { ...NO_ACTIVITIES, days: [sent('2026-12-20')], problems: [] });
    expect(await fetchReadings(NOW + RETRY_AFTER + 1)).toBe(true);
    expect(refusedAt.get()).toBe(0);
  });

  it('forgets the key and every reading when asked to', () => {
    replaceState({ ...emptyState(), readings: [reading('2026-12-20')], activities: [activity], settings: { ...defaultSettings(), garminKey: 'key-made-up', readingsFetchedAt: NOW, readingsGapFrom: '2026-08-23', readingsVersion: 2 } });
    const state = structuredClone(getState());
    forgetReadings(state);
    expect(state.readings).toEqual([]);
    expect(state.settings.garminKey).toBe('');
    expect(state.settings.readingsGapFrom).toBe('');
    expect(state.settings.readingsVersion).toBe(0);
    expect(state.activities).toEqual([]);
    expect(usesReadings(state)).toBe(false);
  });
});

describe('where readings never go', () => {
  const withReadings = (): AppState => ({
    ...emptyState(),
    readings: [reading('2026-12-19'), reading('2026-12-20')],
    activities: [activity],
    settings: { ...defaultSettings(), garminKey: 'key-made-up', readingsFetchedAt: NOW, readingsVersion: 2 },
  });

  it('is a backup file: neither the readings nor the key are in it', () => {
    const file = exportBackup(withReadings(), NOW);
    expect(file).not.toContain('key-made-up');
    expect(file).not.toContain('sleepSeconds');
    expect(file).not.toContain('averageHR');
    expect((JSON.parse(file) as { data: object }).data).not.toHaveProperty('readings');
    expect((JSON.parse(file) as { data: object }).data).not.toHaveProperty('activities');
    const { state } = parseBackup(file);
    expect(state.readings).toEqual([]);
    expect(state.activities).toEqual([]);
    expect(state.settings.garminKey).toBe('');
    expect(state.settings.readingsFetchedAt).toBe(0);
  });

  it('nor out of a file: one that claims to hold readings or a key brings neither', () => {
    const file = JSON.parse(exportBackup(emptyState(), NOW)) as { data: Record<string, unknown> };
    file.data.readings = [reading('2026-12-20')];
    file.data.activities = [activity];
    (file.data.settings as Record<string, unknown>).garminKey = 'somebody-elses-key';
    const { state } = parseBackup(JSON.stringify(file));
    expect(state.readings).toEqual([]);
    expect(state.activities).toEqual([]);
    expect(state.settings.garminKey).toBe('');
  });

  it("restoring a backup keeps this browser's readings and key", () => {
    const current = withReadings();
    const restored = restoreBackup(current, parseBackup(exportBackup(emptyState(), NOW)), NOW);
    expect(restored.readings).toBe(current.readings);
    expect(restored.activities).toBe(current.activities);
    expect(restored.settings.garminKey).toBe('key-made-up');
    expect(restored.settings.readingsFetchedAt).toBe(NOW);
  });

  it('is an account: no reading is a document, and the settings go without the key', () => {
    const view = cloudView(withReadings());
    expect([...view.keys()].filter((key) => /^(readings|activities)/.test(key))).toEqual([]);
    const everything = [...view.values()].join('\n');
    expect(everything).not.toContain('key-made-up');
    expect(everything).not.toContain('sleepSeconds');
    expect(everything).not.toContain('averageHR');
    expect(JSON.parse(view.get(SETTINGS_KEY)!)).not.toHaveProperty('garminKey');
    expect(JSON.parse(view.get(SETTINGS_KEY)!)).not.toHaveProperty('readingsFetchedAt');
    expect(JSON.parse(view.get(SETTINGS_KEY)!)).not.toHaveProperty('readingsGapFrom');
    expect(JSON.parse(view.get(SETTINGS_KEY)!)).not.toHaveProperty('readingsVersion');
  });

  it("nor from one: settings that arrive from the account leave this browser's key alone and bring none", () => {
    const state = withReadings();
    const arriving = JSON.stringify({ ...normalizeSettings({ unit: 'lb' }), garminKey: 'somebody-elses-key', readingsFetchedAt: 5 });
    const change = readRemote({ key: SETTINGS_KEY, kind: 'settings', payload: arriving, deleted: false, format: 1, at: 1 });
    applyChanges(state, [change!]);
    expect(state.settings.unit).toBe('lb');
    expect(state.settings.garminKey).toBe('key-made-up');
    expect(state.settings.readingsFetchedAt).toBe(NOW);
    expect(state.readings).toHaveLength(2);
  });
});
