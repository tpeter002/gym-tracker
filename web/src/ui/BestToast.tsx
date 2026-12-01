import { Trophy } from 'lucide-react';
import { useEffect } from 'react';
import type { BestKind, NewBest } from '../lib/bests';
import { RANK_UP_SHOWN_MS } from '../lib/timing';
import type { WeightUnit } from '../lib/types';
import { setText } from '../lib/units';

const NEWS: Record<BestKind, string> = { best: 'Best set yet', heaviest: 'Heaviest yet', reps: 'Most reps yet' };

/**
 * The moment a set beats everything before it: the rank-up notice's quieter
 * relative, in the same place and for as long. A tap sends it away early.
 */
export function BestToast({ best, unit, onDone }: { best: NewBest; unit: WeightUnit; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, RANK_UP_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [best, onDone]);

  return (
    <div className="rank-up best-up" role="status">
      <button onClick={onDone}>
        <span className="best-up-emblem"><Trophy size={30} aria-hidden /></span>
        <span className="rank-up-text">
          <span className="rank-up-kicker">{NEWS[best.kind]}</span>
          <strong>{setText(best.set, unit)}</strong>
          <span className="rank-up-lift">{best.exerciseName}</span>
        </span>
      </button>
    </div>
  );
}
