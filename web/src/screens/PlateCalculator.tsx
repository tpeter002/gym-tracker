import { useState } from 'react';
import type { CSSProperties } from 'react';
import { BARS, chosenBar, loadBar, PLATES, platesText } from '../lib/plates';
import { useSignal } from '../lib/signal';
import type { WeightUnit } from '../lib/types';
import { fmtNumber, fromKg } from '../lib/units';
import { DecimalField, Segmented } from '../ui/controls';
import { Section } from '../ui/layout';
import { Sheet } from '../ui/overlays';

interface Props {
  /** Shown in the title, so it is clear which lift the sums are for. */
  exerciseName: string;
  unit: WeightUnit;
  /** The weight to start from, in kilograms: the set that is up next. */
  startKg: number | null;
  onClose: () => void;
}

/** Which plates to put on each end of the bar for a weight. It changes nothing in the workout. */
export function PlateCalculator({ exerciseName, unit, startKg, onClose }: Props) {
  // Two decimals: a weight typed in pounds comes back from kilograms as 134.99999….
  const [weight, setWeight] = useState<number | null>(startKg === null ? null : Math.round(fromKg(unit, startKg) * 100) / 100);
  const bars = useSignal(chosenBar);
  const bar = bars[unit];
  const loading = weight === null ? null : loadBar(weight, bar, unit);
  const heaviest = PLATES[unit][0];

  let footer: string;
  if (weight === null) footer = 'Enter what the bar should weigh in all, bar included.';
  else if (!loading) footer = `That is less than the bar itself (${fmtNumber(bar)} ${unit}).`;
  else if (loading.short > 0) {
    footer = `${fmtNumber(loading.total)} ${unit} is the closest these plates get: ${fmtNumber(loading.short)} ${unit} can't be loaded.`;
  } else footer = `${fmtNumber(loading.total)} ${unit} with the bar.`;

  return (
    <Sheet
      title="Plate Calculator"
      onClose={onClose}
      leading={<button className="bar-button strong" onClick={onClose}>Done</button>}
    >
      <Section title={exerciseName}>
        <div className="row">
          <span className="grow">Weight on the bar</span>
          <DecimalField className="field right plate-weight" label="Weight on the bar" placeholder="0" autoFocus={startKg === null} value={weight} onChange={setWeight} />
          <span className="secondary">{unit}</span>
        </div>
        <div className="row">
          Bar
          <Segmented
            label="Bar"
            value={String(bar)}
            options={BARS[unit].map((choice) => ({ value: String(choice), label: `${fmtNumber(choice)} ${unit}` }))}
            onChange={(choice) => chosenBar.set({ ...bars, [unit]: Number(choice) })}
          />
        </div>
      </Section>

      <Section title="Each side" footer={footer}>
        {loading && loading.perSide.length > 0 ? (
          <>
            <div className="plates" aria-hidden>
              <span className="plates-bar" />
              {loading.perSide.map((plate, index) => (
                <span key={index} className="plate" style={{ '--size': plate / heaviest } as CSSProperties}>{fmtNumber(plate)}</span>
              ))}
              <span className="plates-bar end" />
            </div>
            <div className="row centered numeric">{platesText(loading.perSide, (plate) => fmtNumber(plate))}</div>
          </>
        ) : (
          <div className="row secondary">{loading ? 'The empty bar.' : '–'}</div>
        )}
      </Section>
    </Sheet>
  );
}
