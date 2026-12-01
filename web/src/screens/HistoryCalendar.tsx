import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { compareMonths, dayKey, dayTime, monthGrid, monthOf, shiftMonth, workoutsByDay, workoutsPerWeek } from '../lib/calendar';
import type { Month } from '../lib/calendar';
import { navigate } from '../lib/router';
import type { Workout } from '../lib/types';
import { fmtCount, fmtDate, fmtMonthYear, fmtShortDate } from '../lib/units';
import { Section } from '../ui/layout';
import { Sheet } from '../ui/overlays';
import { WorkoutRow } from '../ui/parts';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/**
 * The log at a glance: a month with the days that were trained marked — a tap
 * opens that day's workout — and how many workouts each of the last weeks held.
 * `workouts` are the finished ones.
 */
export function HistoryCalendar({ workouts }: { workouts: Workout[] }) {
  const now = Date.now();
  const thisMonth = monthOf(now);
  const [month, setMonth] = useState<Month>(thisMonth);
  const [dayShown, setDayShown] = useState<Workout[] | null>(null);
  const days = useMemo(() => workoutsByDay(workouts), [workouts]);
  const weeks = useMemo(() => workoutsPerWeek(workouts, now), [workouts, dayKey(now)]);
  // The calendar goes back as far as the log does, and no further forward than today.
  const firstMonth = useMemo(() => monthOf(Math.min(now, ...workouts.map((workout) => workout.startedAt))), [workouts]);
  const inMonth = [...days.entries()].filter(([key]) => key.startsWith(dayKey(dayTime(month, 1)).slice(0, 8)));
  const count = inMonth.reduce((sum, [, list]) => sum + list.length, 0);
  const title = fmtMonthYear(dayTime(month, 1));
  const most = Math.max(1, ...weeks.map((week) => week.count));

  const open = (list: Workout[]) => (list.length === 1 ? navigate(`/history/${list[0].id}`) : setDayShown(list));

  return (
    <>
      <Section label="Calendar" footer={count === 0 ? `No workouts in ${title}.` : `${fmtCount(count, 'workout')} in ${title}.`}>
        <div className="calendar-head">
          <button
            className="icon-button"
            aria-label="Previous month"
            disabled={compareMonths(month, firstMonth) <= 0}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={22} aria-hidden />
          </button>
          <h2 aria-live="polite">{title}</h2>
          <button
            className="icon-button"
            aria-label="Next month"
            disabled={compareMonths(month, thisMonth) >= 0}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={22} aria-hidden />
          </button>
        </div>
        <div className="calendar">
          {WEEKDAYS.map((name, index) => <span key={index} className="calendar-weekday" aria-hidden>{name}</span>)}
          {monthGrid(month).flat().map((day, index) => {
            if (day === null) return <span key={index} />;
            const time = dayTime(month, day);
            const trained = days.get(dayKey(time));
            const isToday = dayKey(time) === dayKey(now);
            if (!trained) return <span key={index} className="calendar-day" aria-current={isToday ? 'date' : undefined}>{day}</span>;
            return (
              <button
                key={index}
                className="calendar-day trained"
                aria-current={isToday ? 'date' : undefined}
                aria-label={`${dayFormat.format(time)}: ${trained.map((workout) => workout.name).join(', ')}`}
                onClick={() => open(trained)}
              >
                {day}
                {trained.length > 1 && <i aria-hidden>{trained.length}</i>}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Workouts per week" footer="The last twelve weeks; a week begins on Monday.">
        <div
          className="week-bars"
          role="img"
          aria-label={`Workouts in each of the last twelve weeks, oldest first: ${weeks.map((week) => week.count).join(', ')}.`}
        >
          {weeks.map((week) => (
            <span key={week.start} className={week.count === 0 ? 'none' : undefined} style={{ '--share': week.count / most } as CSSProperties}>
              <b>{week.count > 0 ? week.count : ''}</b>
              <i />
            </span>
          ))}
        </div>
        <div className="week-bars-axis" aria-hidden>
          <span>{fmtShortDate(weeks[0].start)}</span>
          <span>This week</span>
        </div>
      </Section>

      {dayShown && (
        <Sheet title={fmtDate(dayShown[0].startedAt)} onClose={() => setDayShown(null)} leading={<button className="bar-button strong" onClick={() => setDayShown(null)}>Done</button>}>
          <Section>
            {dayShown.map((workout) => <WorkoutRow key={workout.id} workout={workout} />)}
          </Section>
        </Sheet>
      )}
    </>
  );
}
