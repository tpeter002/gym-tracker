import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { liftLoads, loadStatements, rests, restSetting } from '../../lib/load';
import { fmtRest } from '../../lib/rest';
import type { AppState } from '../../lib/types';
import { Link, LinkRow, Page, Section, ValueRow } from '../../ui/layout';
import { SourceList, StatementRow } from './parts';

const LIFTS_SHOWN = 12;

/** How heavy the sets are, lift by lift, and how long the rests between them. */
export function Load({ state }: { state: AppState }) {
  const { settings } = state;
  const said = useMemo(() => loadStatements(state), [state.workouts, state.exercises]);
  const lifts = useMemo(() => liftLoads(state), [state.workouts, state.exercises]);
  const timed = useMemo(() => rests(state.workouts), [state.workouts]);
  const measured = (seconds: number | null) => (seconds === null ? 'none timed yet' : fmtRest(seconds));

  return (
    <Page title="Load and Rest" back="/analysis">
      <Section title="What it means">
        {said.map((statement) => <StatementRow key={statement.id} statement={statement} />)}
      </Section>

      {lifts.length > 0 && (
        <Section
          title="Heavy sets by lift"
          aside="last 4 weeks"
          footer="Heavy is 80% or more of the lift's max, which is estimated from its best set of twelve weeks. Lifts that carry body weight are left out: only what was added is logged. For muscle size, look at Sets per Muscle instead."
        >
          {lifts.slice(0, LIFTS_SHOWN).map((lift) => (
            <LinkRow key={lift.exerciseId} to={`/exercises/${lift.exerciseId}`}>
              <span className="grow">
                {lift.name}
                <span className="meter thin" aria-hidden><i className="key-direct" style={{ '--share': lift.heavy / lift.sets } as CSSProperties} /></span>
              </span>
              <span className="row-value small">{lift.heavy} of {lift.sets}</span>
            </LinkRow>
          ))}
        </Section>
      )}

      <Section
        title="Between sets"
        aside="last 4 weeks"
        footer={<>From one tick to the next, the set itself included, so the rest alone is a little shorter. The timer's lengths are under <Link to="/settings">Settings → Rest between sets</Link>.</>}
      >
        <ValueRow label="Compound lifts" value={`${measured(timed.compound)} · ${restSetting(settings.compoundRestSeconds, settings)}`} />
        <ValueRow label="Other lifts" value={`${measured(timed.other)} · ${restSetting(settings.restSeconds, settings)}`} />
      </Section>

      <SourceList ids={said.flatMap((statement) => statement.sources)} />
    </Page>
  );
}
