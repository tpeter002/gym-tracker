import { ChartNoAxesColumn, Dumbbell, Footprints, Gauge, HeartPulse, MoveRight, Scale } from 'lucide-react';
import { useMemo } from 'react';
import { areas } from '../../lib/analysis';
import type { AreaId } from '../../lib/analysis';
import type { AppState } from '../../lib/types';
import { LinkRow, Page, Redirect, Section } from '../../ui/layout';
import { Cardio } from './Cardio';
import { Effort } from './Effort';
import { Load } from './Load';
import { Plateaus } from './Plateaus';
import { Recovery } from './Recovery';
import { Volume } from './Volume';
import { Weight } from './Weight';

const ICONS: Record<AreaId, typeof Scale> = {
  volume: ChartNoAxesColumn, effort: Gauge, load: Dumbbell, plateaus: MoveRight, weight: Scale, recovery: HeartPulse, cardio: Footprints,
};

/** The Analysis tab, and the pages behind it. */
export function Analysis({ state, page }: { state: AppState; page: string | undefined }) {
  switch (page) {
    case undefined: return <Overview state={state} />;
    case 'volume': return <Volume state={state} />;
    case 'effort': return <Effort state={state} />;
    case 'load': return <Load state={state} />;
    case 'plateaus': return <Plateaus state={state} />;
    case 'weight': return <Weight state={state} />;
    case 'recovery': return <Recovery state={state} />;
    case 'cardio': return <Cardio state={state} />;
    default: return <Redirect to="/analysis" />;
  }
}

/** Every area in a line; an orange mark on those with something worth a look. */
function Overview({ state }: { state: AppState }) {
  const all = useMemo(() => areas(state), [state]);
  return (
    <Page title="Analysis" large>
      <Section
        label="Areas"
        footer="Everything here rests on published studies, linked beside each line, and says so where they are few or small. What they don't support is left out: injury risk from training load, a planned light week, a single score for today."
      >
        {all.map(({ id, title, line, said }) => {
          const Icon = ICONS[id];
          const watch = said.some((statement) => statement.tone === 'watch');
          return (
            <LinkRow key={id} to={`/analysis/${id}`}>
              <Icon className={watch ? 'warm' : 'row-icon'} size={22} aria-hidden />
              <span className="grow">
                {title}
                {watch && <span className="visually-hidden"> (worth a look)</span>}
                <span className="sub">{line}</span>
              </span>
            </LinkRow>
          );
        })}
      </Section>
    </Page>
  );
}
