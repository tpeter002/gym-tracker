import { describe, expect, it } from 'vitest';
import { effort, effortStatements, weeklyFailure } from '../../src/lib/effort';
import { defaultSettings } from '../../src/lib/types';
import { fmtNumber } from '../../src/lib/units';
import { lift, log, NOW, workout } from './analysis-helpers';
import type { Done } from './analysis-helpers';

// How close to failure the sets end, and how much of that is the assumption.

const bench = lift('Bench Press (Barbell)', 'chest');
const curl = lift('Bicep Curl (Cable)', 'biceps');
const state = (...sessions: Record<string, Done>[]) => log([bench, curl], sessions.map((lifts, index) => workout(index + 1, lifts)));
const say = (...sessions: Record<string, Done>[]) => effortStatements(effort(state(...sessions), NOW), 'rpe');

describe('effort', () => {
  it('counts sets without one as 8.5, or as what is chosen', () => {
    const logged = state({ [bench.id]: { sets: 2, rpe: 10 } }, { [bench.id]: { sets: 2 } });
    expect(effort(logged, NOW)).toMatchObject({ sets: 4, logged: 2, failure: 2, average: 9.25, assumed: 8.5 });
    logged.settings = { ...defaultSettings(), assumedRpe: 7 };
    expect(effort(logged, NOW)).toMatchObject({ failure: 2, average: 8.5 });
  });

  it('never assumes a set went to failure', () => {
    const logged = state({ [bench.id]: { sets: 5 } });
    logged.settings = { ...defaultSettings(), assumedRpe: 10 };
    expect(effort(logged, NOW)!.failure).toBe(0);
    expect(weeklyFailure(logged, NOW, 1)[0].value).toBe(0);
  });

  it('ranks the lifts by how much of them goes to failure', () => {
    const found = effort(state({ [bench.id]: { sets: 4, rpe: 10 }, [curl.id]: { sets: 4, rpe: 9 } }, { [bench.id]: { sets: 4 }, [curl.id]: { sets: 1, rpe: 10 } }), NOW)!;
    expect(found.lifts.map(({ name, failure, sets }) => [name, failure, sets])).toEqual([['Bench Press (Barbell)', 4, 8], ['Bicep Curl (Cable)', 1, 5]]);
  });

  it('counts sets to failure week by week', () => {
    const logged = log([bench], [workout(0, { [bench.id]: { sets: 2, rpe: 10 } }), workout(7, { [bench.id]: { sets: 3, rpe: 10 } }), workout(8, { [bench.id]: { sets: 3, rpe: 9.5 } })]);
    expect(weeklyFailure(logged, NOW, 2).map(({ value }) => value)).toEqual([3, 2]);
  });
});

describe('what is said', () => {
  it('gives the average and how much of it is assumed', () => {
    const [said] = say({ [bench.id]: { sets: 3, rpe: 9 } }, { [bench.id]: { sets: 1 } });
    expect(said).toMatchObject({ tone: 'ok', title: 'Sets end close to failure' });
    expect(said.text).toContain(`about ${fmtNumber(1.1, 1)} reps left`);
    expect(said.text).toContain(`3 of the 4 sets have an effort typed in; the rest count as RPE ${fmtNumber(8.5)}`);
    expect(said.text).toContain('strength comes about equally over a wide range');
  });

  it('makes no claim of it when most of it is assumed', () => {
    const [said] = say({ [bench.id]: { sets: 1, rpe: 9 } }, { [bench.id]: { sets: 9 } });
    expect(said).toMatchObject({ tone: 'info', title: `Close to failure, if the other sets are RPE ${fmtNumber(8.5)}` });
    expect(say({ [bench.id]: { sets: 9 } })).toMatchObject([{ tone: 'info', title: 'No effort typed in' }]);
  });

  it('points at sets that end far from failure', () => {
    expect(say({ [bench.id]: { sets: 4, rpe: 5.5 } })[0]).toMatchObject({ id: 'effort', tone: 'watch', title: 'Sets end far from failure' });
  });

  it('points at a third of the sets or more going to failure, and says how small the studies are', () => {
    const said = say({ [bench.id]: { sets: 2, rpe: 10 }, [curl.id]: { sets: 4, rpe: 8 } });
    expect(said[0]).toMatchObject({ id: 'failure', tone: 'watch', evidence: 'thin', title: 'Many sets go to failure' });
    expect(said[0].text).toContain('2 of 6 did');
    expect(say({ [bench.id]: { sets: 1, rpe: 10 }, [curl.id]: { sets: 9, rpe: 8 } })[1]).toMatchObject({ id: 'failure', tone: 'ok', title: '1 set went to failure' });
  });

  it('speaks the scale the person reads', () => {
    expect(effortStatements(effort(state({ [bench.id]: { sets: 4 } }), NOW), 'rir')[0].text).toContain(`count as ${fmtNumber(1.5)} RIR`);
  });

  it('has nothing to say without sets', () => {
    expect(effort(log([], []), NOW)).toBeNull();
    expect(effortStatements(null, 'rpe')[0].tone).toBe('info');
  });
});
