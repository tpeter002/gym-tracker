import { describe, expect, it } from 'vitest';
import { areas } from '../../src/lib/analysis';
import { plateaus, plateauStatements, plateauSummary } from '../../src/lib/plateaus';
import type { FactorId, Plateau } from '../../src/lib/plateaus';
import { byTone, SOURCES, watched } from '../../src/lib/sources';
import { emptyState } from '../../src/lib/types';
import type { AppState } from '../../src/lib/types';
import { fmtNumber } from '../../src/lib/units';
import { ago, lift, log, night, NOW, over, run, workout } from './analysis-helpers';
import type { Done } from './analysis-helpers';

// What changed along with a lift's standstill — and the overview all of it comes together in.

const bench = lift('Bench Press (Barbell)', 'chest');
const fly = lift('Chest Fly', 'chest');
const HOURS = 3600;

/** Benching every fourth day for sixteen weeks: heavier each time until eight weeks ago, then the same. */
function standstill(before: Done, since: Done, more: Partial<AppState> = {}): AppState {
  const workouts = over(112, 0, 4, (days) => workout(days, { [bench.id]: days >= 56 ? { ...before, weight: 100 - (days - 56) / 4 } : { ...since, weight: 100 } }));
  return log([bench, fly], workouts, more);
}
const the = (plateau: Plateau, id: FactorId) => plateau.factors.find((factor) => factor.id === id);

describe('a standstill', () => {
  it('is set against the time before it, as long as itself', () => {
    const [found, ...rest] = plateaus(standstill({ sets: 5 }, { sets: 3 }), NOW);
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ exercise: bench, sessions: 14, since: ago(56), compared: 56 });
    expect(the(found, 'sets')).toMatchObject({ change: 'less', suspect: true, sources: ['pelland2026'] });
    expect(the(found, 'sessions')).toMatchObject({ change: 'same', suspect: false, note: '' });
    expect(the(found, 'muscle')).toMatchObject({ label: 'All sets for chest', change: 'less' });
    expect(plateauSummary(found)).toContain('What changed since: fewer sets of it and less work for the muscle.');
  });

  it('is said to have no change for the worse when there is none, with a word on a lift that gets few sets', () => {
    const [found] = plateaus(standstill({ sets: 3 }, { sets: 3 }), NOW);
    expect(plateauSummary(found)).toMatch(/Nothing compared here changed for the worse\.$/);
    const [rare] = plateaus(standstill({ sets: 1 }, { sets: 1 }), NOW);
    expect(plateauSummary(rare)).toContain(`It gets few sets, though: ${fmtNumber(1.8, 1)} a week.`);
  });

  it('sees more sets to failure, which are always typed in', () => {
    const [found] = plateaus(standstill({ rpe: 8 }, { rpe: 10 }), NOW);
    expect(the(found, 'failure')).toMatchObject({ before: '0% of sets', since: '100% of sets', change: 'more', suspect: true, thin: true });
    expect(the(plateaus(standstill({}, {}), NOW)[0], 'failure')).toBeUndefined();
  });

  it('sees shorter nights and lower HRV when chance does not explain them', () => {
    const nights = (lately: number, hrv: number) => over(111, 0, 1, (days) =>
      night(days, { sleepSeconds: (days >= 56 ? 7.5 : lately) * HOURS + (days % 5) * 300, hrv: (days >= 56 ? 60 : hrv) + (days % 4) }));
    const [worse] = plateaus(standstill({}, {}, { readings: nights(6.5, 50) }), NOW);
    expect(the(worse, 'sleep')).toMatchObject({ change: 'less', suspect: true, sources: ['knowles2018'] });
    expect(the(worse, 'hrv')).toMatchObject({ change: 'less', suspect: true, thin: true });
    const [alike] = plateaus(standstill({}, {}, { readings: nights(7.4, 60) }), NOW);
    expect(the(alike, 'sleep')).toMatchObject({ change: 'same', suspect: false });
    expect(the(alike, 'hrv')).toMatchObject({ change: 'same' });
  });

  it('sees body weight, and cardio once the watch had recorded some before', () => {
    const bodyWeights = over(100, 0, 10, (days, index) => ({ id: String(index), date: ago(days), kg: days >= 56 ? 82 : 79 }));
    const [found] = plateaus(standstill({}, {}, { bodyWeights, activities: [run(100), ...over(50, 1, 3, (days) => run(days))] }), NOW);
    expect(the(found, 'weight')).toMatchObject({ before: '82 kg', since: '79 kg', change: 'less', suspect: true, sources: ['murphy2022'] });
    expect(the(found, 'cardio')).toMatchObject({ change: 'more', suspect: true });
    const [unknown] = plateaus(standstill({}, {}, { activities: over(50, 1, 3, (days) => run(days)) }), NOW);
    expect(the(unknown, 'cardio')).toBeUndefined();
  });

  it('sees fewer heavy sets, against the max the lift had at the time', () => {
    const [found] = plateaus(standstill({}, {}), NOW);
    expect(the(found, 'heavy')).toMatchObject({ before: '100% of sets', since: '100% of sets', change: 'same', suspect: false });
    const lighter = standstill({}, {});
    // The top set stays, the other two drop to 70 kg.
    for (const session of lighter.workouts.filter(({ startedAt }) => startedAt > ago(56))) session.entries[0].sets.slice(1).forEach((set) => { set.weight = 70; });
    const [less] = plateaus(lighter, NOW);
    expect(the(less, 'heavy')).toMatchObject({ since: '33% of sets', change: 'less', suspect: true, sources: ['currier2023'] });
    expect(plateauSummary(less)).toContain('fewer heavy sets');
  });

  /** Benching at a standstill, `before` it and `since` with so many flys ahead of it. */
  const inPlace = (before: number, since: number) => {
    const state = standstill({}, {});
    for (const session of state.workouts) {
      const ahead = session.startedAt > ago(56) ? since : before;
      const fillers = Array.from({ length: 3 }, (_, index) => ({ ...session.entries[0], id: `${session.id}-filler-${index}`, exerciseId: null, exerciseName: 'Something else' }));
      session.entries = [...fillers.slice(0, ahead), session.entries[0], ...fillers.slice(ahead)];
    }
    return plateaus(state, NOW)[0];
  };

  it('sees a lift that moved back in the session, or forward', () => {
    const back = inPlace(0, 2);
    expect(the(back, 'place')).toMatchObject({ before: '1 of 4', since: '3 of 4', change: 'more', suspect: true, sources: ['nunes2021'] });
    expect(plateauSummary(back)).toContain('What changed since: a later place in the session.');
    expect(the(inPlace(2, 0), 'place')).toMatchObject({ change: 'less', suspect: false });
  });

  it('says so when a lift always comes late, though that is no change', () => {
    const late = inPlace(3, 3);
    expect(the(late, 'place')).toMatchObject({ since: '4 of 4', change: 'same', suspect: true });
    expect(plateauSummary(late)).toMatch(/changed for the worse\. It usually comes late in the session, though strength grows most in the lifts done first\.$/);
    expect(the(inPlace(1, 1), 'place')).toMatchObject({ change: 'same', suspect: false, note: '' });
    expect(the(plateaus(standstill({}, {}), NOW)[0], 'place')).toBeUndefined(); // a lift done alone has no place
  });

  it('compares nothing the log does not reach back for', () => {
    const state = standstill({}, {});
    state.workouts = state.workouts.filter((session) => session.startedAt >= ago(60));
    const [found] = plateaus(state, NOW);
    expect(found.factors).toEqual([]);
    expect(plateauSummary(found)).toContain("doesn't reach far enough back");
  });

  it('is spoken of with what long training looks like', () => {
    const [said] = plateauStatements(plateaus(standstill({}, {}), NOW));
    expect(said).toMatchObject({ tone: 'watch', title: '1 lift has stopped going up' });
    expect(said.text).toContain('Bench Press (Barbell).');
    expect(said.text).toContain('14,690 people');
    expect(plateauStatements([])[0]).toMatchObject({ tone: 'ok', title: 'No lift has stopped going up' });
  });
});

describe('the overview', () => {
  it('has a line for every area, whatever there is', () => {
    const found = areas(emptyState(), NOW);
    expect(found.map(({ id }) => id)).toEqual(['volume', 'effort', 'load', 'plateaus', 'weight', 'recovery', 'cardio']);
    expect(found.every(({ line }) => line.length > 0)).toBe(true);
    expect(found.flatMap(({ said }) => said).some(({ tone }) => tone === 'watch')).toBe(false); // nothing logged is nothing wrong
    expect(found.at(-1)!.line).toBe('Runs, rides, swims and steps from a Garmin watch');
  });

  it('leads with what is worth a look', () => {
    const found = areas(standstill({ sets: 5 }, { sets: 3 }, { activities: [run(3)] }), NOW);
    expect(found.find(({ id }) => id === 'plateaus')!.line).toBe('1 lift has stopped going up');
    expect(found.find(({ id }) => id === 'cardio')!.line).toBe('Less cardio than advised for health');
  });

  it('joins several in one line, and puts them first', () => {
    const said = [
      { id: 'a', tone: 'ok', title: 'A' }, { id: 'b', tone: 'watch', title: 'B' }, { id: 'c', tone: 'info', title: 'C' }, { id: 'd', tone: 'watch', title: 'D' },
    ].map((item) => ({ ...item, text: '', evidence: 'solid', sources: [] })) as Parameters<typeof byTone>[0];
    expect(byTone(said).map(({ id }) => id)).toEqual(['b', 'd', 'a', 'c']);
    expect(watched(said)).toBe('B · D');
    expect(watched([])).toBeNull();
  });

  it('cites every source with an address', () => {
    for (const { cite, url } of Object.values(SOURCES)) {
      expect(cite).toMatch(/ — /);
      expect(url).toMatch(/^https:\/\//);
    }
  });
});
