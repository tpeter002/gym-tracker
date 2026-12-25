import type { Workout } from './types';
import { toDateInputValue } from './units';

// The log laid out on a calendar: which days were trained, and how many
// workouts each week held. Days and weeks are the device's own, and a week
// starts on Monday.

/** A calendar month: `month` counts from 0, as Date does. */
export interface Month {
  year: number;
  month: number;
}

export const monthOf = (time: number): Month => {
  const date = new Date(time);
  return { year: date.getFullYear(), month: date.getMonth() };
};

/** The month `by` months later (earlier, when negative). */
export const shiftMonth = ({ year, month }: Month, by: number): Month => monthOf(new Date(year, month + by, 1).getTime());

/** Negative when `a` is the earlier month, 0 for the same one. */
export const compareMonths = (a: Month, b: Month) => (a.year - b.year) * 12 + (a.month - b.month);

/** Noon of a day of a month: safely inside the day, whatever the clocks did that night. */
export const dayTime = ({ year, month }: Month, day: number) => new Date(year, month, day, 12).getTime();

/**
 * The days of a month in rows of seven, Monday first; null where a row
 * reaches into the month before or after.
 */
export function monthGrid({ year, month }: Month): (number | null)[][] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7; // Monday → 0 … Sunday → 6
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, index) => index + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

/** What a day is filed under: its date as the device's calendar has it. */
export const dayKey = toDateInputValue;

/** The finished workouts by the day they started on, each day's in the order they were done. */
export function workoutsByDay(workouts: readonly Workout[]): Map<string, Workout[]> {
  const days = new Map<string, Workout[]>();
  for (const workout of [...workouts].sort((a, b) => a.startedAt - b.startedAt)) {
    if (workout.endedAt === null) continue;
    const key = dayKey(workout.startedAt);
    days.set(key, [...(days.get(key) ?? []), workout]);
  }
  return days;
}

/** The Monday that begins the week `time` falls in, at midnight. */
export function weekStart(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date.getTime();
}

/** The Mondays of the last `weeks` weeks, oldest first; the last one begins the week of `now`. */
export function weekStarts(now: number, weeks: number): number[] {
  const monday = new Date(weekStart(now));
  // By the calendar, not by 7 × 24 hours: a week with a clock change in it is an hour off.
  return Array.from({ length: weeks }, (_, index) =>
    new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - (weeks - 1 - index) * 7).getTime());
}

export interface WeekCount {
  /** The week's Monday, at midnight. */
  start: number;
  count: number;
}

/** How many workouts were started in each of the last `weeks` weeks, oldest first; the last one is the week of `now`. */
export function workoutsPerWeek(workouts: readonly Workout[], now = Date.now(), weeks = 12): WeekCount[] {
  const starts = weekStarts(now, weeks);
  const counts = new Map(starts.map((start) => [start, 0]));
  for (const workout of workouts) {
    if (workout.endedAt === null) continue;
    const start = weekStart(workout.startedAt);
    if (counts.has(start)) counts.set(start, counts.get(start)! + 1);
  }
  return starts.map((start) => ({ start, count: counts.get(start)! }));
}
