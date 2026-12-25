import { weightStatements, weighInsNote } from './bodyweight';
import { cardioStatements } from './cardio';
import { effort, effortStatements } from './effort';
import { plateaus, plateauStatements } from './plateaus';
import { headline, statements } from './recovery';
import { watched } from './sources';
import type { Statement } from './sources';
import type { AppState } from './types';
import { volume, volumeStatements } from './volume';

// The Analysis tab: every area in a line, and what in any of them is worth a look.

export type AreaId = 'volume' | 'effort' | 'plateaus' | 'weight' | 'recovery' | 'cardio';

export interface Area {
  id: AreaId;
  title: string;
  said: Statement[];
  /** The line under its name. */
  line: string;
}

const area = (id: AreaId, title: string, said: Statement[], otherwise = said[0]?.title ?? ''): Area => ({ id, title, said, line: watched(said) ?? otherwise });

export function areas(state: AppState, now = Date.now()): Area[] {
  const readings = statements(state.readings, now);
  const watchUsed = state.activities.length > 0 || state.readings.length > 0;
  return [
    area('volume', 'Sets per Muscle', volumeStatements(volume(state, now))),
    area('effort', 'Effort', effortStatements(effort(state, now), state.settings.effort)),
    area('plateaus', 'Stalled Lifts', plateauStatements(plateaus(state, now))),
    area('weight', 'Body Weight', weightStatements(state, now), weighInsNote(state.bodyWeights)),
    area('recovery', 'Recovery', readings, headline(readings) ?? readings[0]?.title ?? 'Sleep, HRV and resting heart rate from a Garmin watch'),
    // Without a watch, that it recorded nothing is no news.
    watchUsed
      ? area('cardio', 'Cardio', cardioStatements(state, now))
      : area('cardio', 'Cardio', [], 'Runs, rides and swims from a Garmin watch'),
  ];
}
