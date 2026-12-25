import type { CSSProperties } from 'react';
import { fmtNumber, fmtShortDate } from '../lib/units';

interface Props {
  /** What the bars count, for screen readers: "Workouts". */
  label: string;
  /** One for each week, oldest first; the last one is the week still running. */
  weeks: { start: number; value: number }[];
  decimals?: number;
}

/** A bar for each week with its number on top; a week without anything keeps its place, in grey. */
export function WeekBars({ label, weeks, decimals = 0 }: Props) {
  const most = Math.max(1, ...weeks.map((week) => week.value));
  const text = (value: number) => fmtNumber(value, decimals);
  return (
    <>
      <div className="week-bars" role="img" aria-label={`${label} in each of the last ${weeks.length} weeks, oldest first: ${weeks.map((week) => text(week.value)).join(', ')}.`}>
        {weeks.map((week) => (
          <span key={week.start} className={week.value === 0 ? 'none' : undefined} style={{ '--share': week.value / most } as CSSProperties}>
            <b>{week.value > 0 ? text(week.value) : ''}</b>
            <i />
          </span>
        ))}
      </div>
      <div className="week-bars-axis" aria-hidden>
        <span>{fmtShortDate(weeks[0].start)}</span>
        <span>This week</span>
      </div>
    </>
  );
}
