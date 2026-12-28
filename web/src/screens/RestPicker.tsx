import { Check } from 'lucide-react';
import { fmtRest, REST_CHOICES, setExerciseRest, settingsRest } from '../lib/rest';
import { update } from '../lib/store';
import type { Exercise, Settings } from '../lib/types';
import { Section } from '../ui/layout';
import { Sheet } from '../ui/overlays';

/** "2:00", or "Off" for no rest at all. */
export const restTitle = (seconds: number) => (seconds === 0 ? 'Off' : fmtRest(seconds));

/**
 * The lengths an exercise's rest can have, shortest first: the ones Settings
 * offer, plus the one it has if that is another.
 */
export const restChoices = (own: number | undefined): number[] =>
  [...new Set([...REST_CHOICES, ...(own === undefined ? [] : [own])])].sort((a, b) => a - b);

/** Gives one exercise a rest length of its own, or puts it back to what Settings say. A tap chooses and closes. */
export function RestPicker({ exercise, settings, onClose }: { exercise: Exercise; settings: Settings; onClose: () => void }) {
  const own = exercise.restSeconds;
  const choose = (seconds: number | null) => {
    update((draft) => setExerciseRest(draft, exercise.id, seconds));
    onClose();
  };
  const row = (label: string, seconds: number | null) => {
    const isChosen = seconds === null ? own === undefined : own === seconds;
    return (
      <button key={label} className="row" aria-pressed={isChosen} onClick={() => choose(seconds)}>
        <span className="grow">{label}</span>
        {isChosen && <Check className="row-icon" size={20} aria-hidden />}
      </button>
    );
  };

  return (
    <Sheet title="Rest Between Sets" onClose={onClose}>
      <Section
        title={exercise.name}
        footer="A heavy lift may want longer than the rest. This is kept with the exercise: the next workout rests as long after it."
      >
        {row(`As in Settings (${restTitle(settingsRest(exercise.name, settings))})`, null)}
        {restChoices(own).map((seconds) => row(restTitle(seconds), seconds))}
      </Section>
    </Sheet>
  );
}
