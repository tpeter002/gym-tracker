import { Timer } from 'lucide-react';
import { useState } from 'react';
import { requestStart } from '../lib/actions';
import { SHORT_SETS } from '../lib/short';
import type { Exercise } from '../lib/types';
import { fmtCount } from '../lib/units';
import { Section } from '../ui/layout';
import { Sheet } from '../ui/overlays';
import { ExerciseLabel } from '../ui/parts';
import { SourceList } from './analysis/parts';

/** For a week with time for one workout: the few lifts that keep what was built, and why they are enough. */
export function ShortWorkout({ lifts }: { lifts: Exercise[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Section title="Busy week">
        <button className="row" onClick={() => setOpen(true)}>
          <Timer className="row-icon" size={22} aria-hidden />
          <span className="grow">
            Short Workout
            <span className="sub">{fmtCount(lifts.length, 'lift')}, {SHORT_SETS} sets each: enough to keep your strength for a while</span>
          </span>
        </button>
      </Section>
      {open && (
        <Sheet title="Short Workout" onClose={() => setOpen(false)}>
          <Section
            title={`${SHORT_SETS} sets of each`}
            footer={
              'In a review of the research, younger adults kept their strength and muscle for up to 32 weeks on one session a week and one set per exercise, ' +
              'as long as the weight stayed the same; older ones may need two sessions and two or three sets to keep their muscle. So keep the usual weight and drop the rest. ' +
              'These are the fewest of your own lifts that cover what you have been training. It keeps what you have; it does not build more.'
            }
          >
            {lifts.map((exercise) => <div key={exercise.id} className="row"><ExerciseLabel exercise={exercise} /></div>)}
          </Section>
          <button className="btn btn-primary spaced" onClick={() => { setOpen(false); requestStart({ kind: 'short' }); }}>
            Start Short Workout
          </button>
          <SourceList ids={['spiering2021', 'bickel2011']} />
        </Sheet>
      )}
    </>
  );
}
