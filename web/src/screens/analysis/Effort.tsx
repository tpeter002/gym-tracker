import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { changeSettings } from '../../lib/actions';
import { effort, effortStatements, weeklyFailure } from '../../lib/effort';
import type { AppState } from '../../lib/types';
import { effortLabel } from '../../lib/units';
import { LinkRow, Page, Section } from '../../ui/layout';
import { WeekBars } from '../../ui/WeekBars';
import { SourceList, StatementRow } from './parts';

const CHOICES = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5];
const LIFTS_SHOWN = 8;

/** How close to failure the sets end. */
export function Effort({ state }: { state: AppState }) {
  const { effort: scale, assumedRpe } = state.settings;
  const found = useMemo(() => effort(state), [state.workouts, assumedRpe]);
  const said = useMemo(() => effortStatements(found, scale), [found, scale]);
  const weeks = useMemo(() => weeklyFailure(state), [state.workouts]);

  return (
    <Page title="Effort" back="/analysis">
      <Section title="What it means">
        {said.map((statement) => <StatementRow key={statement.id} statement={statement} />)}
      </Section>

      <Section footer="Used on this page only, for working sets without an effort. Sets to failure are never assumed: they count when the log says so.">
        <label className="row">
          Sets without an effort count as
          <select className="field right" value={assumedRpe} onChange={(event) => changeSettings({ assumedRpe: Number(event.target.value) })}>
            {CHOICES.map((rpe) => <option key={rpe} value={rpe}>{effortLabel(scale, rpe)}</option>)}
          </select>
        </label>
      </Section>

      {weeks.some((week) => week.value > 0) && (
        <Section title={`Sets to failure (${effortLabel(scale, 10)}), week by week`} footer="A week begins on Monday.">
          <WeekBars label="Sets to failure" weeks={weeks} />
        </Section>
      )}

      {found && found.lifts.length > 0 && (
        <Section title="Where sets go to failure" aside="last 4 weeks">
          {found.lifts.slice(0, LIFTS_SHOWN).map((lift) => (
            <LinkRow key={lift.exerciseId} to={`/exercises/${lift.exerciseId}`}>
              <span className="grow">
                {lift.name}
                <span className="meter thin" aria-hidden><i className="key-direct" style={{ '--share': lift.failure / lift.sets } as CSSProperties} /></span>
              </span>
              <span className="row-value small">{lift.failure} of {lift.sets}</span>
            </LinkRow>
          ))}
        </Section>
      )}

      <SourceList ids={said.flatMap((statement) => statement.sources)} />
    </Page>
  );
}
