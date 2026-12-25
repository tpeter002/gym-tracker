import { toDateInputValue } from './units';

// Calendar days as the watch's readings and activities are filed under:
// "2026-12-01", wherever the device is.

const DAY = 86_400_000;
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

/** The day a moment falls on, counted like the above. */
export const dayOf = (time: number): number => dayIndex(dayId(time));

/** Noon of a day, for charts and for writing the date out. */
export const dayTime = (id: string): number => {
  const [year, month, day] = id.split('-').map(Number);
  return new Date(year, month - 1, day, 12).getTime();
};
