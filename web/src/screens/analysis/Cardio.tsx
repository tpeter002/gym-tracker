import { HeartPulse } from 'lucide-react';
import { useMemo } from 'react';
import { activityTitle, cardioPattern, cardioStatements, KIND_TITLES, kindTotals, weeklyMinutes } from '../../lib/cardio';
import { readingsProblem, usesReadings } from '../../lib/readings';
import { useSignal } from '../../lib/signal';
import type { AppState } from '../../lib/types';
import { fmtCount, fmtDayMonth, fmtDistance, fmtDuration, fmtNumber } from '../../lib/units';
import { EmptyState, Link, Page, Section, ValueRow } from '../../ui/layout';
import { WeekBars } from '../../ui/WeekBars';
import { FetchButton, PatternRow, SourceList, StatementRow } from './parts';

const RECENT_SHOWN = 10;

/** The runs, rides and swims the watch recorded: enough of them for health, and how they go with the lifting. */
export function Cardio({ state }: { state: AppState }) {
  const problem = useSignal(readingsProblem);
  const { activities, settings: { unit } } = state;
  const said = useMemo(() => cardioStatements(state), [activities, state.workouts]);
  const pattern = useMemo(() => cardioPattern(state), [activities, state.workouts]);
  const weeks = useMemo(() => weeklyMinutes(activities), [activities]);
  const kinds = useMemo(() => kindTotals(activities), [activities]);

  if (activities.length === 0) {
    const setUp = usesReadings(state);
    return (
      <Page title="Cardio" back="/analysis" trailing={setUp ? <FetchButton /> : undefined}>
        <EmptyState icon={<HeartPulse size={48} aria-hidden />} title="No Activities Yet">
          {setUp ? (
            <p>No run, ride or swim has come from Garmin yet. They come along with the readings; fetch once more to look for them.</p>
          ) : (
            <p>
              The runs, rides and swims a Garmin watch recorded, and how they go with lifting.
              Set it up under <Link to="/settings">Settings → Garmin readings</Link>.
            </p>
          )}
          {problem && <p className="error-text" role="status">{problem}</p>}
        </EmptyState>
      </Page>
    );
  }

  return (
    <Page title="Cardio" back="/analysis" trailing={<FetchButton />}>
      {problem && <p className="banner" role="status">{problem}</p>}

      <Section title="What it means">
        {said.map((statement) => <StatementRow key={statement.id} statement={statement} />)}
      </Section>

      <Section
        title="Minutes a week"
        footer="At moderate effort or its equal: a vigorous minute counts as two, the way the WHO's guideline does. Which minutes were vigorous is Garmin's count; an activity without one counts in full as moderate. A week begins on Monday."
      >
        <WeekBars label="Minutes" weeks={weeks} />
      </Section>

      {kinds.length > 0 && (
        <Section title="Last 4 weeks">
          {kinds.map(({ kind, count, seconds, meters }) => (
            <ValueRow key={kind} label={KIND_TITLES[kind]} value={[`${count} ×`, fmtDuration(seconds), ...(meters !== null ? [fmtDistance(unit, meters)] : [])].join(' · ')} />
          ))}
        </Section>
      )}

      {pattern && (
        <Section
          title="In your own log"
          footer="This sets your own days against each other. It shows what went together, not what caused what, and a handful of sessions proves little."
        >
          <PatternRow pattern={pattern} />
        </Section>
      )}

      <Section title="Latest">
        {[...activities].reverse().slice(0, RECENT_SHOWN).map((activity) => (
          <div key={activity.id} className="row">
            <span className="grow">
              {activityTitle(activity)}
              <span className="sub">{fmtDayMonth(activity.startedAt)}{activity.averageHR !== null && ` · ${fmtNumber(activity.averageHR, 0)} bpm`}</span>
            </span>
            <span className="row-value small">{[fmtDuration(activity.seconds), ...(activity.meters !== null ? [fmtDistance(unit, activity.meters)] : [])].join(' · ')}</span>
          </div>
        ))}
      </Section>

      <SourceList ids={[...said.flatMap((statement) => statement.sources), ...(pattern?.sources ?? [])]}>
        {fmtCount(activities.length, 'activity', 'activities')} from your Garmin account, kept in this browser only.
      </SourceList>
    </Page>
  );
}
