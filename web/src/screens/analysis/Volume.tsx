import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { changeMuscle } from '../../lib/actions';
import { muscleTitle } from '../../lib/types';
import type { AppState } from '../../lib/types';
import { fmtCount, fmtNumber } from '../../lib/units';
import { volume, volumeStatements, weeklySets } from '../../lib/volume';
import type { CountedMuscle } from '../../lib/volume';
import { Link, Page, Section } from '../../ui/layout';
import { WeekBars } from '../../ui/WeekBars';
import { SourceList, StatementRow } from './parts';

/** How many sets each muscle gets in a week. */
export function Volume({ state }: { state: AppState }) {
  const found = useMemo(() => volume(state), [state.workouts, state.exercises]);
  const said = useMemo(() => volumeStatements(found), [found]);
  const [picked, setPicked] = useState<CountedMuscle | null>(null);
  const shown = picked ?? found.muscles[0].muscle;
  const weeks = useMemo(() => weeklySets(state, shown), [state.workouts, state.exercises, shown]);
  const most = Math.max(1, ...found.muscles.map((item) => Math.max(item.sets, item.before ?? 0)));
  const compared = found.muscles.some((item) => item.before !== null);
  const share = (value: number) => ({ '--share': value / most }) as CSSProperties;

  return (
    <Page title="Sets per Muscle" back="/analysis">
      <Section title="What it means">
        {said.map((statement) => <StatementRow key={statement.id} statement={statement} />)}
      </Section>

      {found.workouts > 0 && (
        <>
          <Section
            title="Sets a week"
            aside={found.weeks === 4 ? 'last 4 weeks' : 'since the first workout'}
            footer={
              <>
                Working sets, warm-ups left out. A bench press is a set for the chest, and half a set each for the triceps and shoulders that help;
                counting help as half fitted 67 studies best. Which muscles help in which lift is the app's own list.
              </>
            }
          >
            <p className="legend">
              <span><i className="key-direct" />Meant for it</span>
              <span><i className="key-indirect" />Helping, counted half</span>
              {compared && <span><i className="key-before" />The 4 weeks before</span>}
            </p>
            {found.muscles.map((item) => (
              <button key={item.muscle} className="row meter-row" aria-pressed={item.muscle === shown} onClick={() => setPicked(item.muscle)}>
                <span className="meter-name">{muscleTitle(item.muscle)}</span>
                <span className="meter" aria-hidden>
                  {item.direct > 0 && <i className="key-direct" style={share(item.direct)} />}
                  {item.indirect > 0 && <i className="key-indirect" style={share(item.sets - item.direct)} />}
                  {item.before !== null && <b style={share(item.before)} />}
                </span>
                <span className="meter-value">
                  {fmtNumber(item.sets, 1)}
                  {item.before !== null && <span className="visually-hidden"> sets a week, {fmtNumber(item.before, 1)} before</span>}
                </span>
              </button>
            ))}
          </Section>

          <Section title={`Week by week: ${muscleTitle(shown)}`} footer="Tap a muscle above to see its weeks. A week begins on Monday.">
            <WeekBars label={`Sets for ${muscleTitle(shown).toLowerCase()}`} weeks={weeks} decimals={1} />
          </Section>
        </>
      )}

      {found.unplaced.length > 0 && (
        <Section title="Counted for no muscle" footer="Lifts filed under Other or Full Body belong to no one muscle, so their sets are missing above. Open one to file it under a muscle.">
          {found.unplaced.map(({ exercise, sets, suggestion }) => (
            <div key={exercise.id} className="row split">
              <Link to={`/exercises/${exercise.id}`} className="row-main">
                <span className="grow">{exercise.name}<span className="sub">{fmtCount(sets, 'set')} in four weeks</span></span>
              </Link>
              {suggestion && (
                <button className="bar-button" onClick={() => changeMuscle(exercise.id, suggestion)}>To {muscleTitle(suggestion)}</button>
              )}
            </div>
          ))}
        </Section>
      )}

      <SourceList ids={said.flatMap((statement) => statement.sources)} />
    </Page>
  );
}
