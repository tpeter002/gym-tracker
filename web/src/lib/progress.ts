import { beats, measure, raise } from './bests';
import type { Standing } from './bests';
import type { Workout } from './types';
import { sessionsFor, weightEach } from './workouts';

// Noticing when an exercise has stopped going up: session after session
// without a better set. It only says so; what to change is the lifter's call.

const DAY = 86_400_000;
/** This many sessions in a row without a step up is a standstill… */
export const STALL_SESSIONS = 6;
/** …if those without one stretch over at least this long: six sessions in a fortnight prove little… */
export const STALL_MIN_DAYS = 28;
/** …and the last six are this recent: a lift done now and then was never being pushed. */
export const STALL_WITHIN_DAYS = 84;

export interface Stall {
  /** How many sessions in a row brought nothing new, counting back from the latest. */
  sessions: number;
  /** When the last step up was made. */
  since: number;
}

/** Weights that are the same weight, whatever a unit conversion did to their last digits. */
const weightKey = (kilograms: number) => Math.round(kilograms * 100);

/**
 * Whether the exercise has stood still, judged by its finished sessions. A
 * session is a step up when a working set of it beats everything before that
 * session — a higher estimated one-rep max, more weight, more reps without
 * weight — or does more reps than ever at a weight used before. Null while the
 * latest sessions include such a step, or are too few, too bunched or too old to say.
 */
export function stalled(workouts: readonly Workout[], exerciseId: string, now = Date.now()): Stall | null {
  const sessions = sessionsFor(workouts, exerciseId)
    .map(({ workout, entry }) => ({
      time: workout.startedAt,
      sets: entry.sets.filter((set) => set.isDone && !set.isWarmup).map((set) => ({ set, each: weightEach(entry, set) })),
    }))
    .filter((session) => session.sets.length > 0)
    .reverse(); // oldest first
  // Six that brought nothing, and one before them for those to have been measured against.
  if (sessions.length <= STALL_SESSIONS) return null;
  const recent = sessions.slice(-STALL_SESSIONS);
  if (recent[0].time < now - STALL_WITHIN_DAYS * DAY) return null;

  const standing: Standing = { oneRepMax: 0, weight: 0, reps: 0 };
  const mostRepsAt = new Map<number, number>();
  let lastStep = 0; // the first session is where everything starts from
  sessions.forEach((session, index) => {
    const done = session.sets.map(({ set, each }) => ({ ...measure(each, set), repsDone: set.reps ?? 0 }));
    const steppedUp = done.some((value) =>
      beats(value.oneRepMax, standing.oneRepMax) || beats(value.weight, standing.weight) || beats(value.reps, standing.reps)
      || (value.weight > 0 && value.repsDone > (mostRepsAt.get(weightKey(value.weight)) ?? Infinity)));
    if (steppedUp) lastStep = index;
    // Only now: a session is measured against what came before it, not against its own first set.
    for (const value of done) {
      raise(standing, value);
      if (value.weight > 0) mostRepsAt.set(weightKey(value.weight), Math.max(mostRepsAt.get(weightKey(value.weight)) ?? 0, value.repsDone));
    }
  });

  const without = sessions.length - 1 - lastStep;
  if (without < STALL_SESSIONS) return null;
  // All the sessions without a step, not the last six: a lift done three times a week has six in a fortnight, always.
  if (recent.at(-1)!.time - sessions[lastStep + 1].time < STALL_MIN_DAYS * DAY) return null;
  return { sessions: without, since: sessions[lastStep].time };
}
