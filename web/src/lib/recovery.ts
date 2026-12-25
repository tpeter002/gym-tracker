import { measure } from './bests';
import { dayFromIndex, dayIndex, dayOf, dayTime } from './days';
import { carriesBodyWeight } from './exercises';
import { compare, deviation, mean, median, MIN_PER_SIDE } from './numbers';
import type { Comparison } from './numbers';
import { byTone, watched } from './sources';
import type { SourceId, Statement } from './sources';
import type { Reading, Workout } from './types';
import { fmtCount, fmtDate, fmtNumber } from './units';
import { weightEach } from './workouts';

// What the watch's readings mean for lifting: where sleep, overnight HRV and
// resting heart rate stand against the person's own usual, and what in their
// own log went together with them. sources.ts has the rule for what may be
// said; what is not said here for want of support is that a normal HRV means
// "ready to lift heavy", that training by HRV builds more strength, or that
// Body Battery and stress are a second opinion (they are Garmin's summaries of
// the same heart signal).

// --- the rules, in one place ------------------------------------------------------

/** HRV is read as the average of this many nights; one night moves too much by chance (Plews 2013). */
export const HRV_WEEK = 7;
/** …of which at least this many must have a reading (Plews 2014: three to four a week are enough). */
export const HRV_MIN_NIGHTS = 3;
/** The usual range comes from the four weeks before that week… */
export const BASELINE_DAYS = 28;
/** …if at least this many of their nights have a reading. */
export const BASELINE_MIN_NIGHTS = 14;
/**
 * The usual range is the baseline's mean give or take this many standard
 * deviations. Half of one is the convention of the HRV-guided training
 * trials; no fraction has been shown to be the one that matters (Buchheit 2014).
 */
export const HRV_BAND = 0.5;
/** A resting heart rate counts as raised this many standard deviations above the usual… */
export const RESTING_SDS = 2;
/** …where a deviation is never taken as less than this many beats: from day to day it moves by about 3 (Quer 2020)… */
export const RESTING_MIN_SD = 1.5;
/** …and only when it has stayed there for this many days running. */
export const RESTING_SUSTAINED = 2;
/** A night under this is a short one. The app's own line; the studies do not share one. */
export const SHORT_NIGHT = 6 * 3600;
/** How much the hour of falling asleep moves is taken over a week, as in the study it is read by, from at least this many nights. */
export const REGULARITY_MIN_NIGHTS = 5;
/** The study's most regular sleepers, and its least: the standard deviation of that hour, in minutes (Huang 2020). */
export const REGULAR_MINUTES = 30;
export const IRREGULAR_MINUTES = 90;
/** A reading older than this many days says nothing about today. */
export const STALE_DAYS = 3;

// --- where each reading stands --------------------------------------------------------

type ByDay = ReadonlyMap<number, Reading>;

const byDay = (readings: readonly Reading[]): ByDay => new Map(readings.map((reading) => [dayIndex(reading.id), reading]));

/** The values of one kind over a run of days ending on `last`, oldest first, skipping days without one. */
function valuesOver(days: ByDay, last: number, length: number, read: (reading: Reading) => number | null): number[] {
  const values: number[] = [];
  for (let day = last - length + 1; day <= last; day++) {
    const reading = days.get(day);
    const value = reading ? read(reading) : null;
    if (value !== null) values.push(value);
  }
  return values;
}

// The studies average the logarithm of RMSSD: the raw values lean to one side.
const lnHrv = (reading: Reading) => (reading.hrv !== null ? Math.log(reading.hrv) : null);

export interface HrvStanding {
  /** The average of the week's nights, in milliseconds. */
  week: number;
  /** The person's own usual range. */
  low: number;
  high: number;
  verdict: 'below' | 'within' | 'above';
  /** For how many days running the week's average has been on that side of the range. */
  days: number;
}

/** What is still missing for a standing. */
export interface HrvShort {
  weekNights: number;
  baselineNights: number;
}

function hrvOn(days: ByDay, day: number): Omit<HrvStanding, 'days'> | HrvShort {
  const week = valuesOver(days, day, HRV_WEEK, lnHrv);
  const baseline = valuesOver(days, day - HRV_WEEK, BASELINE_DAYS, lnHrv);
  if (week.length < HRV_MIN_NIGHTS || baseline.length < BASELINE_MIN_NIGHTS) {
    return { weekNights: week.length, baselineNights: baseline.length };
  }
  const [centre, spread, now] = [mean(baseline), deviation(baseline) * HRV_BAND, mean(week)];
  return {
    week: Math.exp(now),
    low: Math.exp(centre - spread),
    high: Math.exp(centre + spread),
    verdict: now < centre - spread - 1e-9 ? 'below' : now > centre + spread + 1e-9 ? 'above' : 'within',
  };
}

/** The week's HRV against the four weeks before it, as of `day`. */
export function hrvStanding(readings: readonly Reading[], day: number): HrvStanding | HrvShort {
  const days = byDay(readings);
  const today = hrvOn(days, day);
  if (!('verdict' in today)) return today;
  let running = 1;
  for (let earlier = day - 1; running < BASELINE_DAYS; earlier--, running++) {
    const then = hrvOn(days, earlier);
    if (!('verdict' in then) || then.verdict !== today.verdict) break;
  }
  return { ...today, days: running };
}

export interface RestingStanding {
  /** The newest reading. */
  latest: number;
  /** The mean of the four weeks before the last one, and how much it moves from day to day. */
  usual: number;
  spread: number;
  /** For how many days running, up to the newest, it has been above the usual range; 0 when it isn't. */
  raisedDays: number;
}

/** Resting heart rate against the same four weeks; null without a recent reading or enough of a baseline. */
export function restingStanding(readings: readonly Reading[], day: number): RestingStanding | null {
  const days = byDay(readings);
  const read = (reading: Reading) => reading.restingHR;
  const baseline = valuesOver(days, day - HRV_WEEK, BASELINE_DAYS, read);
  let newest = day;
  while (newest > day - STALE_DAYS && days.get(newest)?.restingHR == null) newest--;
  const latest = days.get(newest)?.restingHR;
  if (latest == null || baseline.length < BASELINE_MIN_NIGHTS) return null;
  const usual = mean(baseline);
  const spread = Math.max(RESTING_MIN_SD, deviation(baseline));
  let raisedDays = 0;
  for (let earlier = newest; (days.get(earlier)?.restingHR ?? -Infinity) > usual + RESTING_SDS * spread; earlier--) raisedDays++;
  return { latest, usual, spread, raisedDays };
}

export interface SleepStanding {
  /** The newest night, in seconds, and the day it ended on. */
  last: number;
  lastDay: string;
  /** The average of the last seven days' nights, and how many of them there are. */
  week: number;
  nights: number;
  /** How many of those were short ones… */
  short: number;
  /** …and how many short ones there have been running, up to the newest night. */
  shortRunning: number;
}

export function sleepStanding(readings: readonly Reading[], day: number): SleepStanding | null {
  const days = byDay(readings);
  const read = (reading: Reading) => reading.sleepSeconds;
  let newest = day;
  while (newest > day - STALE_DAYS && days.get(newest)?.sleepSeconds == null) newest--;
  const last = days.get(newest)?.sleepSeconds;
  if (last == null) return null;
  const week = valuesOver(days, day, HRV_WEEK, read);
  let shortRunning = 0;
  for (let earlier = newest; (days.get(earlier)?.sleepSeconds ?? Infinity) < SHORT_NIGHT; earlier--) shortRunning++;
  return {
    last,
    lastDay: dayFromIndex(newest),
    week: mean(week),
    nights: week.length,
    short: week.filter((seconds) => seconds < SHORT_NIGHT).length,
    shortRunning,
  };
}

export interface RegularityStanding {
  nights: number;
  /** When the nights began and ended on average, in minutes from midnight. */
  asleep: number;
  awake: number;
  /** The standard deviation of when they began, in minutes. */
  spread: number;
}

/** How regular the last week's nights were; null when too few have their hours. */
export function regularityStanding(readings: readonly Reading[], day: number): RegularityStanding | null {
  const days = byDay(readings);
  const starts = valuesOver(days, day, HRV_WEEK, (reading) => reading.sleepStart);
  const ends = valuesOver(days, day, HRV_WEEK, (reading) => reading.sleepEnd);
  if (starts.length < REGULARITY_MIN_NIGHTS || ends.length < REGULARITY_MIN_NIGHTS) return null;
  return { nights: starts.length, asleep: mean(starts), awake: mean(ends), spread: deviation(starts) };
}

// --- saying it ------------------------------------------------------------------------

/** "7 h 05 min". */
export function fmtSleep(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Minutes from midnight as the clock shows them: −50 is "23:10". */
export function fmtTimeOfDay(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const ms = (value: number) => `${fmtNumber(value, 0)} ms`;
const beats = (value: number) => fmtNumber(value, 0);

export type RecoveryStatement = Statement<'stale' | 'sleep' | 'hrv' | 'resting' | 'regularity'>;

function sleepStatement(sleep: SleepStanding): RecoveryStatement {
  const night = fmtSleep(sleep.last);
  const week = sleep.nights > 1 ? ` The last ${sleep.nights} nights average ${fmtSleep(sleep.week)}.` : '';
  if (sleep.shortRunning >= 2 || sleep.short >= 3) {
    const count = sleep.shortRunning >= 2 ? `The last ${sleep.shortRunning} nights were` : `${sleep.short} of the last ${sleep.nights} nights were`;
    return {
      id: 'sleep', tone: 'watch', evidence: 'solid', sources: ['knowles2018', 'craven2022'],
      title: 'Several short nights',
      text: `${count} under ${fmtSleep(SHORT_NIGHT)} (the newest: ${night}).${week} Short nights in a row cost more strength than a single one does, ` +
        'and it shows on the lifts that use many joints — squat, deadlift, press — more than on single-joint ones.',
    };
  }
  if (sleep.last < SHORT_NIGHT) {
    return {
      id: 'sleep', tone: 'watch', evidence: 'solid', sources: ['craven2022', 'knowles2018'],
      title: 'A short night',
      text: `The newest night was ${night}.${week} After one short night, expect at most a few percent less on heavy lifts — about 3% across the ` +
        'studies pooled, more in the afternoon than in the morning, and more for the lower body than the upper.',
    };
  }
  return {
    id: 'sleep', tone: 'ok', evidence: 'solid', sources: ['craven2022', 'knowles2018'],
    title: 'No run of short nights',
    text: `The newest night was ${night}.${week}${sleep.short > 0 ? ` ${fmtCount(sleep.short, 'night')} of them fell under ${fmtSleep(SHORT_NIGHT)}.` : ''} ` +
      'One short night costs at most a few percent of strength; it is several in a row that add up.',
  };
}

function hrvStatement(hrv: HrvStanding | HrvShort): RecoveryStatement {
  if (!('verdict' in hrv)) {
    const need = hrv.baselineNights < BASELINE_MIN_NIGHTS
      ? `${BASELINE_MIN_NIGHTS - hrv.baselineNights} more nights in the four weeks before this one (there are ${hrv.baselineNights})`
      : `${HRV_MIN_NIGHTS - hrv.weekNights} more this week (there ${hrv.weekNights === 1 ? 'is' : 'are'} ${hrv.weekNights})`;
    return {
      id: 'hrv', tone: 'info', evidence: 'solid', sources: ['plews2013', 'plews2014'],
      title: 'HRV needs more nights',
      text: `One night's HRV moves a lot by chance, so the week's average is read against your own last four weeks. That takes ${need}.`,
    };
  }
  const range = `your own usual range of ${fmtNumber(hrv.low, 0)}–${ms(hrv.high)}`;
  const since = hrv.days > 1 ? `, as it has been for ${hrv.days} days` : '';
  if (hrv.verdict === 'within') {
    return {
      id: 'hrv', tone: 'ok', evidence: 'solid', sources: ['plews2013', 'plews2014', 'flatt2019'],
      title: 'HRV is in your usual range',
      text: `The 7-night average is ${ms(hrv.week)}, inside ${range}${since}. One night's reading moves a lot by chance, which is why the week ` +
        'is what counts. It does not say the muscles have recovered: after hard lifting HRV is back within a day, before strength and soreness are.',
    };
  }
  if (hrv.verdict === 'below') {
    return {
      id: 'hrv', tone: 'watch', evidence: 'thin', sources: ['plews2013', 'flatt2017', 'deOliveira2019', 'manresa2021'],
      title: 'HRV is below your usual range',
      text: `The 7-night average is ${ms(hrv.week)}, under ${range}${since}. In small studies of endurance and team-sport athletes a lower weekly HRV ` +
        'went with heavy load and fatigue; nobody has tested that in lifters. No study shows that lifting by HRV builds more strength ' +
        'than a fixed plan, so take it as a reason to look at sleep, load and how you feel — not as a stop sign.',
    };
  }
  return {
    id: 'hrv', tone: 'ok', evidence: 'thin', sources: ['plews2013', 'buchheit2014'],
    title: 'HRV is above your usual range',
    text: `The 7-night average is ${ms(hrv.week)}, over ${range}${since}. Mostly that is read as being well recovered, though the studies behind it ` +
      'are small and about endurance athletes, and a rise is not always a good sign in them either.',
  };
}

function restingStatement(resting: RestingStanding): RecoveryStatement {
  const usual = `your usual ${beats(resting.usual)} (it moves by about ${beats(resting.spread)} from day to day)`;
  if (resting.raisedDays >= RESTING_SUSTAINED) {
    return {
      id: 'resting', tone: 'watch', evidence: 'solid', sources: ['radin2020', 'quer2020', 'pietila2018'],
      title: 'Resting heart rate is raised',
      text: `It is ${beats(resting.latest)} and has been above ${usual} for ${resting.raisedDays} days. A rise that lasts often goes with an illness ` +
        'coming on, with alcohol or with heavy strain. The watch cannot tell which, and it is no diagnosis.',
    };
  }
  return {
    id: 'resting', tone: 'ok', evidence: 'solid', sources: ['quer2020'],
    title: 'Resting heart rate is where it usually is',
    text: `It is ${beats(resting.latest)}, against ${usual}.${resting.raisedDays === 1 ? ' One higher day by itself means little; it counts when it lasts.' : ''}`,
  };
}

function regularityStatement(nights: RegularityStanding): RecoveryStatement {
  const moved = fmtNumber(nights.spread, 0);
  const about = `Over the last ${nights.nights} nights you fell asleep around ${fmtTimeOfDay(nights.asleep)}, give or take ${moved} minutes. `;
  const found = 'In 1,992 people followed for five years, those whose hour moved by more than 90 minutes had about twice the heart disease of those ' +
    'within 30. In 60,977 others the regular sleepers were less likely to die in the years after, and regularity told more than the length of sleep did. ';
  const limits = 'Both only watched people, mostly around sixty or older, and neither is about lifting.';
  if (nights.spread > IRREGULAR_MINUTES) {
    return { id: 'regularity', tone: 'watch', evidence: 'thin', sources: ['huang2020', 'windred2024'], title: 'Irregular bedtimes', text: about + found + limits };
  }
  return {
    id: 'regularity', tone: 'ok', evidence: 'thin', sources: ['huang2020', 'windred2024'],
    title: nights.spread <= REGULAR_MINUTES ? 'Regular bedtimes' : 'Fairly regular bedtimes',
    text: about + found + limits,
  };
}

/** What the newest readings say, most telling first. Empty without any reading. */
export function statements(readings: readonly Reading[], now = Date.now()): RecoveryStatement[] {
  if (readings.length === 0) return [];
  const today = dayOf(now);
  const newest = readings.reduce((latest, reading) => (reading.id > latest ? reading.id : latest), '');
  if (today - dayIndex(newest) >= STALE_DAYS) {
    return [{
      id: 'stale', tone: 'info', evidence: 'solid', sources: [],
      title: 'No recent readings',
      text: `The newest is from ${fmtDate(dayTime(newest))}. They are fetched whenever the app is opened within reach of the analyzer — and the watch has to have synced with Garmin Connect first.`,
    }];
  }
  const found: RecoveryStatement[] = [];
  const sleep = sleepStanding(readings, today);
  if (sleep) found.push(sleepStatement(sleep));
  if (readings.some((reading) => reading.hrv !== null)) found.push(hrvStatement(hrvStanding(readings, today)));
  const resting = restingStanding(readings, today);
  if (resting) found.push(restingStatement(resting));
  const regularity = regularityStanding(readings, today);
  if (regularity) found.push(regularityStatement(regularity));
  return byTone(found);
}

/** One line for where there is room for no more: what is outside the usual, or that nothing is. */
export function headline(found: readonly Statement[]): string | null {
  if (found.length === 0 || found[0].id === 'stale') return null;
  return watched(found) ?? (found.some((statement) => statement.tone === 'ok') ? 'Nothing outside your usual range' : null);
}

// --- what went together in the person's own log ------------------------------------------

/** How far back a lift's earlier sessions count as its recent form. */
const FORM_WITHIN_DAYS = 120;
/** A session is measured against this many sessions before it, and needs at least two of them. */
const FORM_SESSIONS = 3;
/** One lift counts for at most this much either way: a deload at half the weight says nothing about the night before. */
const FORM_LIMIT = 0.25;

export interface SessionForm {
  workoutId: string;
  /** The day it was started on. */
  day: number;
  startedAt: number;
  /** Its top sets against the same lifts' recent form: 0.02 is 2% above. */
  form: number;
}

/**
 * Each lift's best set of a workout, by estimated one-rep max. Lifts done without
 * weight have none, nor do those that carry body weight: a share of the added
 * weight says nothing of the share of what was lifted.
 */
export function sessionBests(workout: Workout): Map<string, number> {
  const bests = new Map<string, number>();
  for (const entry of workout.entries) {
    if (!entry.exerciseId || carriesBodyWeight(entry.exerciseName)) continue;
    for (const set of entry.sets) {
      if (!set.isDone || set.isWarmup) continue;
      const best = measure(weightEach(entry, set), set).oneRepMax;
      if (best > 0) bests.set(entry.exerciseId, Math.max(bests.get(entry.exerciseId) ?? 0, best));
    }
  }
  return bests;
}

/**
 * How each finished workout went, measured against itself: every lift's best
 * set (by estimated one-rep max) against the median of its last three
 * sessions. Measuring against recent form, not against the first session,
 * keeps getting stronger over the months from looking like an effect of
 * whatever is being compared.
 */
export function sessionForms(workouts: readonly Workout[]): SessionForm[] {
  const history = new Map<string, { time: number; best: number }[]>();
  const forms: SessionForm[] = [];
  const finished = workouts.filter((workout) => workout.endedAt !== null).sort((a, b) => a.startedAt - b.startedAt);
  for (const workout of finished) {
    const against: number[] = [];
    for (const [exerciseId, best] of sessionBests(workout)) {
      const earlier = history.get(exerciseId) ?? [];
      const recent = earlier.filter((session) => session.time >= workout.startedAt - FORM_WITHIN_DAYS * 86_400_000).slice(-FORM_SESSIONS);
      if (recent.length >= 2) {
        const change = best / median(recent.map((session) => session.best)) - 1;
        against.push(Math.max(-FORM_LIMIT, Math.min(FORM_LIMIT, change)));
      }
      history.set(exerciseId, [...earlier, { time: workout.startedAt, best }]);
    }
    if (against.length > 0) forms.push({ workoutId: workout.id, startedAt: workout.startedAt, day: dayOf(workout.startedAt), form: mean(against) });
  }
  return forms;
}

export interface Pattern {
  id: 'sleepAndLifts' | 'hrvAndLifts' | 'trainingAndHrv' | 'cardioAndLifts';
  title: string;
  text: string;
  /** clear: more than chance produces. unclear: within it. few: not enough days to compare. */
  state: 'clear' | 'unclear' | 'few';
  sources: SourceId[];
}

const points = (fraction: number) => fmtNumber(Math.abs(fraction) * 100, 1);
/** A form in words: "1.5% above" (one's recent form). */
export const againstForm = (form: number) => (Math.abs(form) < 0.0005 ? 'level with' : `${points(form)}% ${form > 0 ? 'above' : 'below'}`);
export const chanceVerdict = (found: Comparison, unit: string) => (found.clear
  ? `That gap of ${points(found.difference)} ${unit} is more than chance alone produces (give or take ${points(found.margin)}).`
  : `That gap of ${points(found.difference)} ${unit} is within what chance alone produces (give or take ${points(found.margin)}), so it says nothing either way yet.`);

/** Sessions split at the middle of what the night before them measured: the lower half against the upper. */
function halves(forms: readonly SessionForm[], days: ByDay, read: (reading: Reading) => number | null) {
  const measured = forms.flatMap((session) => {
    const reading = days.get(session.day);
    const value = reading ? read(reading) : null;
    return value === null ? [] : [{ form: session.form, value }];
  });
  if (measured.length === 0) return { sides: [0, 0], middle: 0, found: null };
  const middle = median(measured.map((session) => session.value));
  const lower = measured.filter((session) => session.value < middle).map((session) => session.form);
  const upper = measured.filter((session) => session.value >= middle).map((session) => session.form);
  return { sides: [lower.length, upper.length], middle, found: compare(lower, upper) };
}

const tooFew = (sides: number[], halves: string, what: string) =>
  `This sets the ${halves} half of your nights before training against the other half, and needs ${MIN_PER_SIDE} sessions on each side that have ` +
  `${what} on record and lifts done at least twice before. There are ${sides[0]} and ${sides[1]} so far.`;

/**
 * What in the person's own log went together with the readings. These are
 * associations between days that differ in more ways than the one compared
 * (Daza 2018), and they are worded that way.
 */
export function patterns(readings: readonly Reading[], workouts: readonly Workout[]): Pattern[] {
  if (readings.length === 0) return [];
  const days = byDay(readings);
  const forms = sessionForms(workouts);
  const found: Pattern[] = [];

  const sleep = halves(forms, days, (reading) => reading.sleepSeconds);
  found.push(sleep.found ? {
    id: 'sleepAndLifts', title: 'Lifting after your shorter nights', state: sleep.found.clear ? 'clear' : 'unclear', sources: ['craven2022', 'daza2018'],
    text: `After nights under ${fmtSleep(sleep.middle)} — the shorter half of your nights before training, ${fmtCount(sleep.found.first.count, 'session')} — ` +
      `your top sets ran ${againstForm(sleep.found.first.mean)} your recent form; after the longer ones (${fmtCount(sleep.found.second.count, 'session')}), ` +
      `${againstForm(sleep.found.second.mean)} it. ${chanceVerdict(sleep.found, 'points')}`,
  } : {
    id: 'sleepAndLifts', title: 'Lifting after your shorter nights', state: 'few', sources: ['daza2018'],
    text: tooFew(sleep.sides, 'shorter', "the night's sleep"),
  });

  const hrv = halves(forms, days, (reading) => reading.hrv);
  found.push(hrv.found ? {
    id: 'hrvAndLifts', title: 'Lifting after your lower-HRV nights', state: hrv.found.clear ? 'clear' : 'unclear', sources: ['deOliveira2019', 'daza2018'],
    text: `After nights with HRV under ${ms(hrv.middle)} — the lower half, ${fmtCount(hrv.found.first.count, 'session')} — your top sets ran ` +
      `${againstForm(hrv.found.first.mean)} your recent form; after the higher ones (${fmtCount(hrv.found.second.count, 'session')}), ` +
      `${againstForm(hrv.found.second.mean)} it. ${chanceVerdict(hrv.found, 'points')} A trial that timed lifting by HRV found no gain in strength from it.`,
  } : {
    id: 'hrvAndLifts', title: 'Lifting after your lower-HRV nights', state: 'few', sources: ['daza2018'],
    text: tooFew(hrv.sides, 'lower-HRV', "the night's HRV"),
  });

  // The night that follows a day: its reading is filed under the day after.
  const trained = new Set(workouts.filter((workout) => workout.endedAt !== null).map((workout) => dayOf(workout.startedAt)));
  const logSince = Math.min(...trained);
  const [after, rested]: number[][] = [[], []];
  for (const [day, reading] of days) {
    if (reading.hrv !== null && day > logSince) (trained.has(day - 1) ? after : rested).push(Math.log(reading.hrv));
  }
  const nights = compare(after, rested);
  // The difference of two logarithms is a ratio: −0.06 is about 6% lower.
  const percent = (difference: number) => fmtNumber(Math.abs(Math.expm1(difference)) * 100, 0);
  const nightsApart = (difference: number) =>
    percent(difference) === '0' ? 'about the same as' : `${percent(difference)}% ${difference < 0 ? 'lower' : 'higher'} than`;
  found.push(nights ? {
    id: 'trainingAndHrv', title: 'The night after training', state: nights.clear ? 'clear' : 'unclear', sources: ['marasingha2022', 'flatt2019'],
    text: `In the ${nights.first.count} nights after a day you trained, HRV averaged ${nightsApart(nights.difference)} ` +
      `in the ${nights.second.count} after a rest day. ` + (nights.clear
      ? `That is more than chance alone produces (give or take ${percent(nights.margin)} points). `
      : `That is within what chance alone produces (give or take ${percent(nights.margin)} points). `) +
      'A dip right after hard lifting is the usual finding, bigger the more was done, and it is normally gone within a day.',
  } : {
    id: 'trainingAndHrv', title: 'The night after training', state: 'few', sources: ['marasingha2022'],
    text: `This needs ${MIN_PER_SIDE} nights with HRV after a day you trained and ${MIN_PER_SIDE} after a rest day; there are ${after.length} and ${rested.length} so far.`,
  });
  return found;
}

// --- for the charts -------------------------------------------------------------------------

export interface TrendPoint {
  time: number;
  value: number;
}

/** One value a day, oldest first, for the days from `since` on that have one. */
export function daily(readings: readonly Reading[], read: (reading: Reading) => number | null, since = -Infinity): TrendPoint[] {
  return [...readings]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .flatMap((reading) => {
      const value = read(reading);
      const time = dayTime(reading.id);
      return value === null || time < since ? [] : [{ time, value }];
    });
}

/** HRV as it is read: each day's average over the week ending on it, where the week has enough nights. */
export function hrvTrend(readings: readonly Reading[], since = -Infinity): TrendPoint[] {
  const days = byDay(readings);
  const [first, last] = [Math.min(...days.keys()), Math.max(...days.keys())];
  const trend: TrendPoint[] = [];
  for (let day = first; day <= last; day++) {
    const week = valuesOver(days, day, HRV_WEEK, lnHrv);
    const time = dayTime(dayFromIndex(day));
    if (week.length >= HRV_MIN_NIGHTS && time >= since) trend.push({ time, value: Math.exp(mean(week)) });
  }
  return trend;
}
