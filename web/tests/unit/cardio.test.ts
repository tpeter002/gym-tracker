import { describe, expect, it } from 'vitest';
import { activityKind, mergeActivities, readActivity } from '../../src/lib/activities';
import {
  activityTitle, cardioPattern, cardioStatements, dailySteps, guidelineMinutes, isTogether, kindTotals, stepStatements, weeklyMinutes, weeklySteps,
} from '../../src/lib/cardio';
import { emptyState } from '../../src/lib/types';
import { fmtDistance } from '../../src/lib/units';
import { ago, DAY, lift, log, night, NOW, over, run, workout } from './analysis-helpers';

// The runs, rides and swims: taking them in, and what is said about them.

const HOUR = 3_600_000;
const sent = (values: Record<string, unknown> = {}) => ({
  id: '7', date: '2026-12-18', started_at: NOW - 2 * DAY, type: 'treadmill_running', seconds: 1800, meters: 5000, average_hr: 140,
  moderate_minutes: 5, vigorous_minutes: 20, ...values,
});

describe("an activity from the analyzer's answer", () => {
  it('is read into one', () => {
    expect(readActivity(sent())).toEqual({
      id: '7', day: '2026-12-18', startedAt: NOW - 2 * DAY, kind: 'run', indoor: true, seconds: 1800, meters: 5000, averageHR: 140, moderateMinutes: 5, vigorousMinutes: 20,
    });
  });

  it('may lack what the watch did not measure, or what cannot be true', () => {
    expect(readActivity(sent({ meters: null, average_hr: 900, moderate_minutes: undefined, vigorous_minutes: '20' })))
      .toMatchObject({ meters: null, averageHR: null, moderateMinutes: null, vigorousMinutes: null });
  });

  it.each([
    [{ id: 7 }], [{ id: '' }], [{ date: '2026-02-30' }], [{ started_at: null }], [{ seconds: 5 }], [{ type: 'strength_training' }], [{ type: 4 }],
  ])('is nothing with %j', (values) => {
    expect(readActivity(sent(values))).toBeNull();
  });

  it.each([
    ['running', 'run'], ['treadmill_running', 'run'], ['trail_running', 'run'], ['lap_swimming', 'swim'], ['open_water_swimming', 'swim'],
    ['cycling', 'ride'], ['road_biking', 'ride'], ['virtual_ride', 'ride'], ['indoor_cycling', 'ride'], ['walking', 'walk'], ['hiking', 'walk'],
    ['indoor_rowing', 'row'], ['elliptical', 'other'], ['stair_climbing', 'other'], ['indoor_cardio', 'other'], ['tennis', 'other'],
    ['strength_training', null], ['yoga', null], ['breathwork', null], ['bouldering', null], ['rock_climbing', null], ['motorcycling', null], ['', null],
  ])('%s is a %s', (type, kind) => {
    expect(activityKind(type)).toBe(kind);
  });

  it('is named by what it was done on', () => {
    expect(activityTitle(run(1))).toBe('Treadmill run');
    expect(activityTitle(run(1, { indoor: false }))).toBe('Running');
    expect(activityTitle(run(1, { kind: 'swim' }))).toBe('Swimming');
  });
});

describe('taking activities in', () => {
  it('adds new ones, replaces those that came again, and drops what was deleted at Garmin', () => {
    const [old, gone, changed] = [run(60), run(10), run(5)];
    const state = { ...emptyState(), activities: [old, gone, changed] };
    const again = { ...changed, seconds: 2400 };
    mergeActivities(state, [again, run(1, { id: 'new' })], gone.day, NOW);
    expect(state.activities.map(({ id }) => id)).toEqual([old.id, changed.id, 'new']);
    expect(state.activities[1].seconds).toBe(2400);
  });

  it('drops nothing when the list may be incomplete', () => {
    const state = { ...emptyState(), activities: [run(10)] };
    mergeActivities(state, [run(1)], null, NOW);
    expect(state.activities).toHaveLength(2);
  });

  it('leaves everything as it is when nothing differs, and lets go of what is over a year old', () => {
    const state = { ...emptyState(), activities: [run(10)] };
    const { activities } = state;
    mergeActivities(state, [{ ...activities[0] }], activities[0].day, NOW);
    expect(state.activities).toBe(activities);
    state.activities = [run(500), ...activities];
    mergeActivities(state, [], null, NOW);
    expect(state.activities).toEqual(activities);
  });
});

describe('minutes', () => {
  it('count double when vigorous, and in full as moderate without a count', () => {
    expect(guidelineMinutes(run(1))).toBe(50);
    expect(guidelineMinutes(run(1, { moderateMinutes: null, vigorousMinutes: null }))).toBe(30);
    expect(guidelineMinutes(run(1, { moderateMinutes: 0, vigorousMinutes: 0 }))).toBe(0); // a stroll the watch counted nothing for
  });

  it('are added up by week and by kind', () => {
    const activities = [run(0), run(0, { kind: 'swim', meters: null }), run(7), run(50)];
    expect(weeklyMinutes(activities, NOW, 2).map(({ value }) => value)).toEqual([50, 100]);
    expect(kindTotals(activities, NOW)).toEqual([{ kind: 'run', count: 2, seconds: 3600, meters: 10_000 }, { kind: 'swim', count: 1, seconds: 1800, meters: null }]);
  });

  it('go with a distance in the units one lifts in', () => {
    expect(fmtDistance('kg', 5000)).toBe('5 km');
    expect(fmtDistance('lb', 1609.344 * 3)).toBe('3 mi');
  });
});

describe('what is said', () => {
  const bench = lift('Bench Press (Barbell)', 'chest');
  const say = (activities = over(26, 2, 4, (days) => run(days)), workouts = [workout(6, { [bench.id]: {} })]) => cardioStatements({ activities, workouts }, NOW);

  it("sets the minutes against the WHO's, and says it is about health", () => {
    const few = say(over(26, 2, 12, (days) => run(days))); // three times 50 in four weeks
    expect(few[0]).toMatchObject({ id: 'cardio', tone: 'watch', title: 'Less cardio than advised for health' });
    expect(few[0].text).toContain('about 38 minutes a week');
    expect(few[0].text).toContain('150 to 300');
    expect(few[0].text).toContain("activity that wasn't recorded is missing");
    const enough = say(over(27, 0, 2, (days) => run(days))); // fourteen times 50
    expect(enough[0]).toMatchObject({ tone: 'ok', title: 'Enough cardio for health' });
  });

  it('says what cardio takes from lifting, and how much of it came close to it', () => {
    const [, together] = say();
    expect(together).toMatchObject({ id: 'together', tone: 'ok', sources: ['schumann2022', 'huiberts2024'] });
    expect(together.text).toContain('1 of 7 activities came within 3 hours of lifting');
  });

  it('says there was none when there was none', () => {
    expect(say([run(40)])[0]).toMatchObject({ tone: 'info', title: 'No cardio recorded in the last four weeks' });
  });

  it('takes less than three hours between the two as one session', () => {
    const session = workout(1, { [bench.id]: {} }); // an hour long
    const at = (hours: number) => run(1, { startedAt: ago(1) + hours * HOUR, seconds: 1800 });
    expect([-3.6, -3.4, -1, 0.5, 3.9, 4.1].map((hours) => isTogether(at(hours), session))).toEqual([false, true, true, true, true, false]);
  });
});

describe('steps', () => {
  const walked = (steps: number | null, from = 27, to = 1) => over(from, to, 1, (days) => night(days, { steps }));

  it('are averaged over four weeks, without today, which is not over', () => {
    expect(dailySteps([...walked(8000), night(0, { steps: 300 })], NOW)).toBe(8000);
    expect(dailySteps([...walked(2000, 60, 30), ...walked(9000)], NOW)).toBe(9000);
  });

  it('need a week of days with a count; one kept from before steps were fetched has none', () => {
    expect(dailySteps(walked(8000, 6, 1), NOW)).toBeNull();
    expect(dailySteps(walked(8000, 7, 1), NOW)).toBe(8000);
    expect(dailySteps(walked(null), NOW)).toBeNull();
    const { steps: _steps, ...old } = night(3);
    expect(dailySteps([...walked(8000, 6, 1), old as ReturnType<typeof night>], NOW)).toBeNull();
    expect(stepStatements(walked(8000, 6, 1), NOW)).toEqual([]);
  });

  it.each([[4940, 'watch', 'Few steps a day', 'About 4,900 on'], [6000, 'ok', 'A fair number of steps a day', 'About 6,000 on'], [12_340, 'ok', 'Plenty of steps a day', 'About 12,300 on']])(
    '%i a day is said to be what it is, as something that goes together', (steps, tone, title, amount) => {
      const [said] = stepStatements(walked(steps), NOW);
      expect(said).toMatchObject({ id: 'steps', tone, title, sources: ['ding2025', 'paluch2022'] });
      expect(said.text).toContain(amount);
      expect(said.text).toContain('not what causes what');
    });

  it('are shown a week at a time, as the average day in thousands', () => {
    // NOW is a Sunday: the week still running has the six days before it, the one before all seven.
    const found = weeklySteps([...walked(6000, 13, 7), ...walked(9000, 6, 1), night(0, { steps: 100 })], NOW, 3);
    expect(found.map(({ value }) => value)).toEqual([0, 6, 9]);
  });
});

describe('lifting the day after cardio', () => {
  const bench = lift('Bench Press (Barbell)', 'chest');
  // Twenty sessions two days apart; before every other one a run, and those go worse.
  const workouts = over(40, 2, 2, (days, index) => workout(days, { [bench.id]: { weight: index % 2 ? 90 + (index % 3) : 100 + (index % 3) } }));

  it('is set against lifting without', () => {
    const activities = over(38, 2, 4, (days) => run(days + 0.5));
    const found = cardioPattern(log([bench], workouts, { activities }))!;
    expect(found.state).toBe('clear');
    expect(found.text).toContain('With cardio in the 24 hours before');
    expect(found.text).toContain('more than chance alone produces');
  });

  it('needs five sessions on each side, and leaves out the time before the first activity', () => {
    const found = cardioPattern(log([bench], workouts, { activities: [run(8.5), run(4.5)] }))!;
    expect(found.state).toBe('few');
    expect(found.text).toContain('There are 1 and 2 so far.');
    expect(cardioPattern(log([bench], workouts))).toBeNull();
  });
});
