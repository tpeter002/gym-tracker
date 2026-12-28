import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/lib/exercises';
import { dayFromIndex, dayId, dayIndex } from '../../src/lib/days';
import { compare, MIN_PER_SIDE } from '../../src/lib/numbers';
import {
  BASELINE_DAYS, BASELINE_MIN_NIGHTS, daily, fmtSleep, fmtTimeOfDay, headline, HRV_BAND, HRV_MIN_NIGHTS, HRV_WEEK, hrvStanding, hrvTrend,
  patterns, regularityStanding, RESTING_SDS, RESTING_SUSTAINED, restingStanding, sessionForms, SHORT_NIGHT, sleepStanding, STALE_DAYS, statements,
} from '../../src/lib/recovery';
import type { HrvStanding, RecoveryStatement as Statement } from '../../src/lib/recovery';
import { shortCite, SOURCES } from '../../src/lib/sources';
import { emptyState } from '../../src/lib/types';
import type { AppState, Reading } from '../../src/lib/types';
import { addExercise, finishWorkout, startEmpty } from '../../src/lib/workouts';

// What the watch's readings are said to mean, and what is deliberately not said.

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 20, 9, 0).getTime();
const TODAY = dayIndex(dayId(NOW));
const HOURS = 3600;

type Values = Partial<Omit<Reading, 'id'>>;
const blank: Omit<Reading, 'id'> = {
  hrv: null, hrvStatus: null, sleepSeconds: null, sleepStart: null, sleepEnd: null, sleepScore: null, restingHR: null, stress: null, batteryHigh: null, batteryLow: null, steps: null,
};
/** The reading of the day `daysAgo` before today. */
const day = (daysAgo: number, values: Values): Reading => ({ id: dayFromIndex(TODAY - daysAgo), ...blank, ...values });
/** One reading a day from `from` days ago to `to` days ago, each made by `values`. */
const days = (from: number, to: number, values: (daysAgo: number) => Values): Reading[] =>
  Array.from({ length: from - to + 1 }, (_, index) => day(from - index, values(from - index)));

/** Five weeks of ordinary nights: HRV swinging between 54 and 66, seven and a half hours, a pulse of 49 to 51. */
const ordinary = (): Reading[] => days(34, 0, (ago) => ({ hrv: ago % 2 ? 54 : 66, sleepSeconds: 7.5 * HOURS, restingHR: 49 + (ago % 3) }));
const replace = (readings: Reading[], changed: Reading[]): Reading[] => {
  const ids = new Set(changed.map((reading) => reading.id));
  return [...readings.filter((reading) => !ids.has(reading.id)), ...changed].sort((a, b) => (a.id < b.id ? -1 : 1));
};
const the = (found: Statement[], id: Statement['id']) => found.find((statement) => statement.id === id)!;

describe('the rules', () => {
  it('are what the page says they are', () => {
    expect([HRV_WEEK, HRV_MIN_NIGHTS, BASELINE_DAYS, BASELINE_MIN_NIGHTS, HRV_BAND]).toEqual([7, 3, 28, 14, 0.5]);
    expect([RESTING_SDS, RESTING_SUSTAINED, SHORT_NIGHT, STALE_DAYS, MIN_PER_SIDE]).toEqual([2, 2, 6 * HOURS, 3, 5]);
  });
});

describe('bedtimes', () => {
  const nights = (starts: number[]) => days(starts.length - 1, 0, (ago) => ({ sleepSeconds: 7 * HOURS, sleepStart: starts[starts.length - 1 - ago], sleepEnd: 420 }));

  it('are read over a week by how much they move', () => {
    const standing = regularityStanding(nights([-60, -40, -60, -40, -60, -40, -50]), TODAY)!;
    expect(standing).toMatchObject({ nights: 7, asleep: -50, awake: 420 });
    expect(standing.spread).toBeCloseTo(10, 0);
    expect(regularityStanding(nights([-60, -40, -60, -40]), TODAY)).toBeNull();
  });

  it.each([
    [[-60, -40, -60, -40, -60, -40, -50], 'ok', 'Regular bedtimes'],
    [[-60, 30, -60, 30, -60, 30, -50], 'ok', 'Fairly regular bedtimes'],
    [[-120, 120, -120, 120, -120, 120, 0], 'watch', 'Irregular bedtimes'],
  ])('%j is %s: %s', (starts, tone, title) => {
    const said = the(statements(nights(starts), NOW), 'regularity');
    expect(said).toMatchObject({ tone, title, evidence: 'thin', sources: ['huang2020', 'windred2024'] });
    expect(said.text).toContain('neither is about lifting');
  });

  it('are written as the clock shows them', () => {
    expect([-50, 0, 420, 1439, -1440].map(fmtTimeOfDay)).toEqual(['23:10', '00:00', '07:00', '23:59', '00:00']);
  });
});

describe('HRV', () => {
  it("is the week's average against the range of the four weeks before it", () => {
    const standing = hrvStanding(ordinary(), TODAY) as HrvStanding;
    // Averaged as logarithms, the way the studies do: the middle of 54 and 66 is their geometric mean.
    const middle = Math.sqrt(54 * 66);
    expect(standing.verdict).toBe('within');
    expect(standing.week).toBeGreaterThan(54);
    expect(standing.week).toBeLessThan(66);
    expect(standing.low).toBeLessThan(middle);
    expect(standing.high).toBeGreaterThan(middle);
    // Half a standard deviation either side — narrower than the nights themselves swing.
    expect(standing.low).toBeGreaterThan(54);
    expect(standing.high).toBeLessThan(66);
    expect(Math.log(standing.high) - Math.log(middle)).toBeCloseTo(Math.log(middle) - Math.log(standing.low), 6);
  });

  it('is below the range when the week as a whole has dropped, and says for how many days', () => {
    const low = replace(ordinary(), days(6, 0, () => ({ hrv: 45 })));
    const standing = hrvStanding(low, TODAY) as HrvStanding;
    expect(standing.verdict).toBe('below');
    expect(Math.round(standing.week)).toBe(45);
    expect(standing.days).toBeGreaterThanOrEqual(3); // it takes a few low nights to pull a week under
    expect(standing.days).toBeLessThanOrEqual(7);
    const statement = the(statements(low, NOW), 'hrv');
    expect(statement.tone).toBe('watch');
    expect(statement.title).toBe('HRV is below your usual range');
    expect(statement.text).toContain('The 7-night average is 45 ms');
    expect(statement.text).toContain(`for ${standing.days} days`);
  });

  it('is not moved by one night a quarter under the usual', () => {
    const oneNight = replace(ordinary(), [day(0, { hrv: 46, sleepSeconds: 7.5 * HOURS, restingHR: 50 })]);
    expect((hrvStanding(oneNight, TODAY) as HrvStanding).verdict).toBe('within');
    expect(the(statements(oneNight, NOW), 'hrv').tone).toBe('ok');
  });

  it('is above the range when the week has risen', () => {
    const high = replace(ordinary(), days(6, 0, () => ({ hrv: 80 })));
    expect((hrvStanding(high, TODAY) as HrvStanding).verdict).toBe('above');
    expect(the(statements(high, NOW), 'hrv').tone).toBe('ok'); // not a warning
  });

  it('says what is missing rather than guess: three nights this week, fourteen in the four weeks before', () => {
    const fewWeeks = days(15, 0, () => ({ hrv: 60 })); // nine nights of baseline
    expect(hrvStanding(fewWeeks, TODAY)).toEqual({ weekNights: 7, baselineNights: 9 });
    const need = the(statements(fewWeeks, NOW), 'hrv');
    expect(need.tone).toBe('info');
    expect(need.text).toContain('5 more nights in the four weeks before this one (there are 9)');

    const quietWeek = [...days(34, 7, () => ({ hrv: 60 })), day(1, { hrv: 60 }), day(0, { hrv: 60 })];
    expect(hrvStanding(quietWeek, TODAY)).toEqual({ weekNights: 2, baselineNights: 28 });
    expect(the(statements(quietWeek, NOW), 'hrv').text).toContain('1 more this week (there are 2)');
  });

  it('is left out altogether for a watch that measures none', () => {
    const without = days(34, 0, () => ({ sleepSeconds: 7 * HOURS, restingHR: 50 }));
    expect(statements(without, NOW).map((statement) => statement.id).sort()).toEqual(['resting', 'sleep']);
  });

  it('is charted the way it is read: a point for each day whose week has enough nights', () => {
    const trend = hrvTrend([day(10, { hrv: 50 }), day(9, { hrv: 50 }), day(8, { hrv: 72 }), day(0, { hrv: 60 })]);
    // The third night makes the first week of three; four days on, the first night has left the window and two are too few.
    expect(trend).toHaveLength(5);
    expect(trend[0].value).toBeCloseTo(Math.cbrt(50 * 50 * 72), 6);
    expect(daily([day(2, { restingHR: 50 }), day(1, {}), day(0, { restingHR: 52 })], (reading) => reading.restingHR).map((point) => point.value)).toEqual([50, 52]);
  });
});

describe('resting heart rate', () => {
  it('is raised only when it has been well above the usual for two days running', () => {
    const calm = restingStanding(ordinary(), TODAY)!;
    expect(calm.usual).toBeCloseTo(50, 0);
    expect(calm.raisedDays).toBe(0);
    expect(the(statements(ordinary(), NOW), 'resting').tone).toBe('ok');

    // 49–51 moves by under a beat; a deviation is never taken as less than 1.5, so "well above" starts over 53.
    const oneDay = replace(ordinary(), [day(0, { hrv: 66, sleepSeconds: 7.5 * HOURS, restingHR: 57 })]);
    expect(restingStanding(oneDay, TODAY)!.raisedDays).toBe(1);
    const once = the(statements(oneDay, NOW), 'resting');
    expect(once.tone).toBe('ok');
    expect(once.text).toContain('One higher day by itself means little');

    const lasting = replace(ordinary(), days(2, 0, (ago) => ({ hrv: ago % 2 ? 54 : 66, sleepSeconds: 7.5 * HOURS, restingHR: 58 })));
    expect(restingStanding(lasting, TODAY)!.raisedDays).toBe(3);
    const raised = the(statements(lasting, NOW), 'resting');
    expect(raised.tone).toBe('watch');
    expect(raised.text).toContain('It is 58 and has been above your usual 50');
    expect(raised.text).toContain('for 3 days');
    expect(raised.text).toContain('no diagnosis');
  });

  it('is not raised by a rate that is merely at the top of its usual range', () => {
    const atTheTop = replace(ordinary(), days(2, 0, () => ({ hrv: 60, sleepSeconds: 7.5 * HOURS, restingHR: 53 })));
    expect(restingStanding(atTheTop, TODAY)!.raisedDays).toBe(0);
  });

  it('judges a pulse that jumps about by its own swings', () => {
    // A usual of 50 that moves by five either way: 58 is nothing out of the ordinary for it.
    const jumpy = replace(days(34, 3, (ago) => ({ restingHR: ago % 2 ? 45 : 55 })), days(2, 0, () => ({ restingHR: 58 })));
    expect(restingStanding(jumpy, TODAY)!.raisedDays).toBe(0);
  });

  it('says nothing without a recent reading or two weeks to compare with', () => {
    expect(restingStanding(days(10, 0, () => ({ restingHR: 50 })), TODAY)).toBeNull();
    expect(restingStanding(days(34, 4, () => ({ restingHR: 50 })), TODAY)).toBeNull();
  });
});

describe('sleep', () => {
  it('says what one short night costs, with the figures of the pooled studies', () => {
    const short = replace(ordinary(), [day(0, { hrv: 66, sleepSeconds: 5.25 * HOURS, restingHR: 50 })]);
    expect(sleepStanding(short, TODAY)).toMatchObject({ last: 5.25 * HOURS, lastDay: dayFromIndex(TODAY), nights: 7, short: 1, shortRunning: 1 });
    const statement = the(statements(short, NOW), 'sleep');
    expect(statement.tone).toBe('watch');
    expect(statement.title).toBe('A short night');
    expect(statement.text).toContain('The newest night was 5 h 15 min.');
    expect(statement.text).toContain('at most a few percent less');
    expect(statement.sources).toContain('craven2022');
  });

  it('says that several in a row add up: two running, or three in the week', () => {
    const running = replace(ordinary(), days(1, 0, () => ({ hrv: 60, sleepSeconds: 5 * HOURS, restingHR: 50 })));
    const two = the(statements(running, NOW), 'sleep');
    expect(two.title).toBe('Several short nights');
    expect(two.text).toContain('The last 2 nights were under 6 h 00 min');

    const scattered = replace(ordinary(), [6, 4, 2].map((ago) => day(ago, { hrv: 60, sleepSeconds: 5.5 * HOURS, restingHR: 50 })));
    const three = the(statements(scattered, NOW), 'sleep');
    expect(three.title).toBe('Several short nights');
    expect(three.text).toContain('3 of the last 7 nights were under 6 h 00 min');
    expect(three.sources).toContain('knowles2018');
  });

  it('is at ease otherwise, and still says what a short night would cost', () => {
    const statement = the(statements(ordinary(), NOW), 'sleep');
    expect(statement.tone).toBe('ok');
    expect(statement.text).toContain('The newest night was 7 h 30 min. The last 7 nights average 7 h 30 min.');
  });

  it("takes yesterday's night when today's has not arrived yet", () => {
    const untilYesterday = ordinary().filter((reading) => reading.id !== dayFromIndex(TODAY));
    expect(sleepStanding(untilYesterday, TODAY)!.lastDay).toBe(dayFromIndex(TODAY - 1));
  });

  it('writes a length of sleep out in hours and minutes', () => {
    expect(fmtSleep(7 * HOURS + 5 * 60)).toBe('7 h 05 min');
    expect(fmtSleep(5.99 * HOURS)).toBe('5 h 59 min');
  });
});

describe('what is said', () => {
  it('puts what is outside the usual first, and sums it up in a line', () => {
    const rough = replace(ordinary(), days(6, 0, () => ({ hrv: 45, sleepSeconds: 5 * HOURS, restingHR: 50 })));
    const found = statements(rough, NOW);
    expect(found.map((statement) => [statement.id, statement.tone])).toEqual([['sleep', 'watch'], ['hrv', 'watch'], ['resting', 'ok']]);
    expect(headline(found)).toBe('Several short nights · HRV is below your usual range');
    expect(headline(statements(ordinary(), NOW))).toBe('Nothing outside your usual range');
  });

  it('is nothing about today when the newest reading is days old', () => {
    const old = ordinary().filter((reading) => dayIndex(reading.id) <= TODAY - STALE_DAYS);
    const found = statements(old, NOW);
    expect(found.map((statement) => statement.id)).toEqual(['stale']);
    expect(found[0].title).toBe('No recent readings');
    expect(headline(found)).toBeNull();
    expect(statements([], NOW)).toEqual([]);
    expect(headline([])).toBeNull();
  });

  it('always names what it rests on, and owns up to thin evidence', () => {
    const cases = [
      ordinary(),
      replace(ordinary(), days(6, 0, () => ({ hrv: 45, sleepSeconds: 5 * HOURS, restingHR: 58 }))),
      replace(ordinary(), days(6, 0, () => ({ hrv: 80, sleepSeconds: 5.5 * HOURS, restingHR: 50 }))),
      replace(ordinary(), [day(0, { hrv: 60, sleepSeconds: 5 * HOURS, restingHR: 57 })]),
    ];
    for (const readings of cases) {
      for (const statement of statements(readings, NOW)) {
        expect(statement.sources.length, statement.title).toBeGreaterThan(0);
        for (const id of statement.sources) expect(SOURCES[id].url).toMatch(/^https:\/\//);
        // Reading HRV against one's own range is sound; what a week outside it means for a lifter is not settled.
        if (statement.id === 'hrv' && statement.title !== 'HRV is in your usual range') expect(statement.evidence).toBe('thin');
      }
    }
  });

  it('never says what the research does not support', () => {
    const everything = [
      ordinary(),
      replace(ordinary(), days(6, 0, () => ({ hrv: 45, sleepSeconds: 5 * HOURS, restingHR: 58, stress: 80, batteryHigh: 30 }))),
      replace(ordinary(), days(6, 0, () => ({ hrv: 80, sleepSeconds: 9 * HOURS, restingHR: 45, stress: 10, batteryHigh: 100 }))),
    ].flatMap((readings) => statements(readings, NOW)).map((statement) => `${statement.title} ${statement.text}`).join(' ').toLowerCase();
    // Not a go-ahead, not a prescription, not a diagnosis, and nothing built on Garmin's derived scores.
    for (const phrase of ['ready', 'you should', 'skip', 'rest day', 'injur', 'dehydrat', 'body battery', 'stress', 'overtrain']) {
      expect(everything, phrase).not.toContain(phrase);
    }
    expect(everything).toContain('not as a stop sign');
    expect(everything).toContain('does not say the muscles have recovered');
  });

  it('names its sources briefly for a line of links', () => {
    expect(shortCite('plews2013')).toBe('Plews et al. 2013');
    expect(shortCite('garminHrv')).toBe('Garmin');
    for (const source of Object.values(SOURCES)) expect(source.cite.length).toBeGreaterThan(20);
  });
});

describe('setting two sets of days against each other', () => {
  it('needs five on each side', () => {
    expect(compare([1, 2, 3, 4], [1, 2, 3, 4, 5, 6])).toBeNull();
    expect(compare([1, 2, 3, 4, 5], [1, 2, 3, 4, 5])).not.toBeNull();
  });

  it("gives the difference with Welch's 95% margin, and calls it clear only beyond that", () => {
    // Both sides vary by 2.5, five each: the error of the difference is 1, on 8 degrees of freedom — t = 2.306.
    const close = compare([1, 2, 3, 4, 5], [3, 4, 5, 6, 7])!;
    expect(close.difference).toBe(-2);
    expect(close.margin).toBeCloseTo(2.306, 3);
    expect(close.clear).toBe(false);
    const apart = compare([1, 2, 3, 4, 5], [5, 6, 7, 8, 9])!;
    expect(apart.difference).toBe(-4);
    expect(apart.clear).toBe(true);
    expect(apart.first).toEqual({ count: 5, mean: 3 });
  });

  it('does not fall over when nothing varies', () => {
    expect(compare([2, 2, 2, 2, 2], [2, 2, 2, 2, 2])).toMatchObject({ difference: 0, margin: 0, clear: false });
    expect(compare([2, 2, 2, 2, 2], [3, 3, 3, 3, 3])).toMatchObject({ difference: -1, margin: 0, clear: true });
  });
});

// --- the log ----------------------------------------------------------------------------

const BENCH = 'Bench Press (Barbell)';

function fresh(): AppState {
  const state = emptyState();
  seedLibrary(state);
  return state;
}

/** A finished session of bench press `daysAgo` before today, one working set of `weight` × 5. */
function session(state: AppState, daysAgo: number, weight: number, name = BENCH): string {
  const start = NOW - daysAgo * DAY;
  const id = startEmpty(state, start);
  addExercise(state, id, state.exercises.find((exercise) => exercise.name === name)!.id);
  const entry = state.workouts.find((workout) => workout.id === id)!.entries[0];
  entry.sets = [{ id: `${id}-set`, weight, reps: 5, rpe: null, isWarmup: false, isDone: true }];
  finishWorkout(state, id, start + 3_600_000);
  return id;
}

describe('how a session went', () => {
  it("is its top sets against the median of the lift's last three sessions", () => {
    const state = fresh();
    [100, 100, 100, 102, 90].forEach((weight, index) => session(state, 20 - index * 3, weight));
    const forms = sessionForms(state.workouts);
    // The first two have nothing to be measured against yet.
    expect(forms.map((form) => Number(form.form.toFixed(4)))).toEqual([0, 0.02, -0.1]);
    expect(forms.map((form) => form.day)).toEqual([TODAY - 14, TODAY - 11, TODAY - 8]);
  });

  it('follows the lift up, so getting stronger over the months is not taken for an effect', () => {
    const state = fresh();
    Array.from({ length: 10 }, (_, index) => session(state, 60 - index * 6, 80 + index * 2.5));
    const forms = sessionForms(state.workouts).map((form) => form.form);
    // Every session is a small step above the three before it — not ten, twenty, thirty percent above the first.
    for (const form of forms) expect(form).toBeLessThan(0.07);
  });

  it('counts one lift for a quarter either way at most, and forgets sessions from over four months back', () => {
    const state = fresh();
    [100, 100, 40].forEach((weight, index) => session(state, 20 - index * 3, weight)); // a deload at well under half
    expect(sessionForms(state.workouts).map((form) => form.form)).toEqual([-0.25]);

    const longAgo = fresh();
    session(longAgo, 200, 100);
    session(longAgo, 190, 100);
    session(longAgo, 5, 100);
    expect(sessionForms(longAgo.workouts)).toEqual([]);
  });

  it('leaves out warm-ups, unticked sets and a workout still in progress', () => {
    const state = fresh();
    [100, 100, 100].forEach((weight, index) => session(state, 20 - index * 3, weight));
    const latest = state.workouts.at(-1)!;
    latest.entries[0].sets.push(
      { id: 'warm', weight: 300, reps: 5, rpe: null, isWarmup: true, isDone: true },
      { id: 'unticked', weight: 300, reps: 5, rpe: null, isWarmup: false, isDone: false },
    );
    const running = startEmpty(state, NOW);
    addExercise(state, running, state.exercises.find((exercise) => exercise.name === BENCH)!.id);
    expect(sessionForms(state.workouts).map((form) => form.form)).toEqual([0]);
  });
});

describe('what went together in the log', () => {
  /** Twelve sessions three days apart; `after(index)` gives the night before each one and the weight lifted. */
  function logged(after: (index: number) => { values: Values; weight: number }): { state: AppState; readings: Reading[] } {
    const state = fresh();
    const readings: Reading[] = [];
    // Two sessions first, for the later ones to be measured against.
    session(state, 45, 100);
    session(state, 42, 100);
    for (let index = 0; index < 12; index++) {
      const daysAgo = 39 - index * 3;
      const { values, weight } = after(index);
      session(state, daysAgo, weight);
      readings.push(day(daysAgo, values));
    }
    return { state, readings };
  }
  const pattern = (found: ReturnType<typeof patterns>, id: string) => found.find((item) => item.id === id)!;

  it('finds lifts that ran lower after the shorter nights, and says how sure that is', () => {
    const { state, readings } = logged((index) => (index % 2
      ? { values: { sleepSeconds: (5.5 + (index % 3) * 0.1) * HOURS }, weight: 97 + (index % 3) }
      : { values: { sleepSeconds: (7.5 + (index % 3) * 0.1) * HOURS }, weight: 101 + (index % 3) }));
    const found = pattern(patterns(readings, state.workouts), 'sleepAndLifts');
    expect(found.state).toBe('clear');
    expect(found.text).toContain('the shorter half of your nights before training, 6 sessions');
    // Numbers are written the way the device's region writes them: 3.1 or 3,1.
    expect(found.text).toMatch(/your top sets ran \d([.,]\d)?% below your recent form; after the longer ones \(6 sessions\), \d([.,]\d)?% above it\./);
    expect(found.text).toContain('more than chance alone produces (give or take');
  });

  it('says so when the gap is within what chance produces', () => {
    const { state, readings } = logged((index) => ({
      values: { sleepSeconds: (index % 2 ? 5.5 : 7.5) * HOURS, hrv: index % 2 ? 50 : 70 },
      weight: [100, 103, 97, 101, 99, 102, 98, 100, 104, 96, 100, 101][index],
    }));
    const found = patterns(readings, state.workouts);
    expect(pattern(found, 'sleepAndLifts').state).toBe('unclear');
    expect(pattern(found, 'sleepAndLifts').text).toContain('within what chance alone produces');
    expect(pattern(found, 'sleepAndLifts').text).toContain('so it says nothing either way yet');
    // HRV gets the same comparison, and the reminder that no trial found lifting by it to help.
    expect(pattern(found, 'hrvAndLifts').state).toBe('unclear');
    expect(pattern(found, 'hrvAndLifts').text).toContain('After nights with HRV under');
    expect(pattern(found, 'hrvAndLifts').text).toContain('found no gain in strength');
  });

  it('counts what it has when that is too little to compare', () => {
    const state = fresh();
    [100, 100, 100, 100, 100].forEach((weight, index) => session(state, 20 - index * 3, weight));
    const readings = [day(14, { sleepSeconds: 6 * HOURS, hrv: 50 }), day(11, { sleepSeconds: 7 * HOURS, hrv: 60 }), day(8, { sleepSeconds: 8 * HOURS, hrv: 70 })];
    const found = patterns(readings, state.workouts);
    expect(found.map((item) => item.state)).toEqual(['few', 'few', 'few']);
    expect(pattern(found, 'sleepAndLifts').text).toContain('needs 5 sessions on each side');
    expect(pattern(found, 'sleepAndLifts').text).toContain('There are 1 and 2 so far.');
    // No reading follows a training day here; the three there are follow days without a workout.
    expect(pattern(found, 'trainingAndHrv').text).toContain('there are 0 and 3 so far');
    expect(patterns([], state.workouts)).toEqual([]);
  });

  it('sets the nights after training against the nights after rest days', () => {
    const state = fresh();
    for (let index = 0; index < 8; index++) session(state, 30 - index * 3, 100); // days 30, 27, … 9 ago
    // The night after a day is filed under the next day: lower after training, by about a tenth.
    const readings = days(29, 5, (ago) => ({ hrv: ((ago + 1) % 3 === 0 ? 54 : 60) + (ago % 2) }));
    const found = pattern(patterns(readings, state.workouts), 'trainingAndHrv');
    expect(found.state).toBe('clear');
    expect(found.text).toMatch(/^In the 8 nights after a day you trained, HRV averaged (9|10|11)% lower than in the 17 after a rest day\./);
    expect(found.sources).toContain('marasingha2022');
  });

  it('only counts nights since the log began: before it, a day without a workout was not known to be a rest day', () => {
    const state = fresh();
    for (let index = 0; index < 6; index++) session(state, 12 - index * 2, 100); // the log starts 12 days ago
    const readings = days(60, 0, () => ({ hrv: 60 }));
    const found = pattern(patterns(readings, state.workouts), 'trainingAndHrv');
    // Eleven nights from the day after the first workout on: six after training, the rest after rest days.
    expect(found.text).toContain('In the 6 nights after a day you trained, HRV averaged about the same as in the 6 after a rest day');
  });
});
