import { describe, expect, it } from 'vitest';
import { compareMonths, dayKey, dayTime, monthGrid, monthOf, shiftMonth, weekStart, workoutsByDay, workoutsPerWeek } from '../../src/lib/calendar';
import type { Workout } from '../../src/lib/types';

// The log on a calendar: the month's grid, the days that were trained, workouts per week.

const at = (year: number, month: number, day: number, hour = 18, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime();
const workout = (id: string, startedAt: number, finished = true): Workout =>
  ({ id, name: id, startedAt, endedAt: finished ? startedAt + 3_600_000 : null, notes: '', entries: [] });

describe('a month laid out', () => {
  it('starts each row on Monday and leaves the days of other months empty', () => {
    // December 2026 begins on a Tuesday and ends on a Thursday.
    expect(monthGrid({ year: 2026, month: 11 })).toEqual([
      [null, 1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12, 13],
      [14, 15, 16, 17, 18, 19, 20],
      [21, 22, 23, 24, 25, 26, 27],
      [28, 29, 30, 31, null, null, null],
    ]);
  });

  it('takes as many rows as the month needs', () => {
    // February 2027 is exactly four weeks, Monday to Sunday.
    expect(monthGrid({ year: 2027, month: 1 })).toEqual([
      [1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14], [15, 16, 17, 18, 19, 20, 21], [22, 23, 24, 25, 26, 27, 28],
    ]);
    // A month that begins on a Sunday: one day in its first row. August 2027 needs six rows.
    const august = monthGrid({ year: 2027, month: 7 });
    expect(august[0]).toEqual([null, null, null, null, null, null, 1]);
    expect(august).toHaveLength(6);
    expect(august.flat().filter((day) => day !== null)).toHaveLength(31);
    // A leap year's February.
    expect(monthGrid({ year: 2028, month: 1 }).flat().filter((day) => day !== null)).toHaveLength(29);
  });

  it('steps from month to month across the turn of the year', () => {
    expect(monthOf(at(2026, 12, 1))).toEqual({ year: 2026, month: 11 });
    expect(shiftMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth({ year: 2027, month: 0 }, -1)).toEqual({ year: 2026, month: 11 });
    expect(shiftMonth({ year: 2026, month: 11 }, -14)).toEqual({ year: 2025, month: 9 });
    expect(compareMonths({ year: 2026, month: 11 }, { year: 2027, month: 0 })).toBeLessThan(0);
    expect(compareMonths({ year: 2027, month: 2 }, { year: 2026, month: 11 })).toBe(3);
    expect(compareMonths({ year: 2026, month: 5 }, { year: 2026, month: 5 })).toBe(0);
  });

  it('names a day by its date, and finds a moment inside it', () => {
    expect(dayKey(at(2026, 12, 1, 0, 0))).toBe('2026-12-01');
    expect(dayKey(at(2026, 12, 1, 23, 59))).toBe('2026-12-01');
    expect(dayKey(dayTime({ year: 2026, month: 11 }, 31))).toBe('2026-12-31');
  });
});

describe('the days that were trained', () => {
  it('are the days finished workouts started on, each with its workouts in order', () => {
    const days = workoutsByDay([
      workout('evening', at(2026, 12, 1, 19)),
      workout('morning', at(2026, 12, 1, 7)),
      workout('late', at(2026, 12, 3, 23, 30)), // started before midnight: it belongs to the 3rd
      workout('running', at(2026, 12, 4), false),
    ]);
    expect([...days.keys()]).toEqual(['2026-12-01', '2026-12-03']);
    expect(days.get('2026-12-01')!.map((item) => item.id)).toEqual(['morning', 'evening']);
    expect(workoutsByDay([]).size).toBe(0);
  });
});

describe('workouts per week', () => {
  const NOW = at(2026, 12, 3, 12); // a Thursday

  it('begins a week on Monday at midnight', () => {
    expect(weekStart(NOW)).toBe(at(2026, 11, 30, 0));
    expect(weekStart(at(2026, 11, 30, 0))).toBe(at(2026, 11, 30, 0)); // Monday itself
    expect(weekStart(at(2026, 12, 6, 23, 59))).toBe(at(2026, 11, 30, 0)); // the Sunday that ends it
    expect(weekStart(at(2026, 12, 7, 0))).toBe(at(2026, 12, 7, 0));
  });

  it('counts the last twelve weeks, oldest first, this week last', () => {
    const weeks = workoutsPerWeek([
      workout('this-1', at(2026, 11, 30, 6)), workout('this-2', at(2026, 12, 2)),
      workout('last', at(2026, 11, 29, 23)), // Sunday night: the week before
      workout('long-ago', at(2026, 9, 14, 9)), // the Monday that begins the twelfth week back
      workout('too-old', at(2026, 9, 13, 9)),
      workout('running', at(2026, 12, 3, 8), false),
    ], NOW);
    expect(weeks).toHaveLength(12);
    expect(weeks.map((week) => week.count)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
    expect(weeks[0].start).toBe(at(2026, 9, 14, 0));
    expect(weeks.at(-1)!.start).toBe(at(2026, 11, 30, 0));
  });

  it('keeps its weeks whole across a change of the clocks', () => {
    // Wherever the tests run: every week still begins on a Monday at midnight.
    for (const week of workoutsPerWeek([], at(2027, 4, 15), 30)) {
      const start = new Date(week.start);
      expect([start.getDay(), start.getHours(), start.getMinutes()]).toEqual([1, 0, 0]);
    }
  });

  it('can be asked for another number of weeks', () => {
    expect(workoutsPerWeek([workout('one', NOW)], NOW, 4).map((week) => week.count)).toEqual([0, 0, 0, 1]);
  });
});
