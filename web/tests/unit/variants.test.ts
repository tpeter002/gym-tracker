import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../../src/lib/library';
import { SOURCES } from '../../src/lib/sources';
import { variantNotes } from '../../src/lib/variants';

// The notes on lifts that a training study found to differ from another for the same muscle.

const ids = (name: string) => variantNotes(name).map(({ id }) => id);

describe('a note on a lift', () => {
  it.each([
    ['Seated Leg Curl (Machine)', ['legCurlSeated']], ['Lying Leg Curl (Machine)', ['legCurlLying']], ['Leg Curl', ['legCurlLying']],
    ['Triceps Rope Pushdown (Cable)', ['tricepsSide']], ['Overhead Triceps Extension (Cable)', ['tricepsOverhead']],
    ['Seated Calf Raise (Machine)', ['calvesSeated']], ['Standing Calf Raise (Dumbbell)', ['calvesStanding']],
    ['Squat (Barbell)', ['squatDepth', 'squatRectus']], ['Leg Extension (Machine)', ['legExtension']], ['Hip Thrust (Barbell)', ['hipThrust']],
    ['Incline Bench Press (Dumbbell)', ['benchIncline']], ['Bench Press (Barbell)', ['benchFlat']],
    ['Incline Curl (Dumbbell)', ['curlIncline']], ['Preacher Curl (Machine)', ['curlPreacher']],
  ])('is there for %s', (name, expected) => expect(ids(name)).toEqual(expected));

  it.each([
    'Lat Pushdown', 'Nordic Hamstring Curl', 'Standing Leg Curl (Machine)', 'Bulgarian Split Squat (Dumbbell)', 'Hack Squat (Machine)', 'Front Squat (Barbell)', 'Leg Press', 'Overhead Press (Barbell)',
    'Back Extension', 'Lateral Raise (Cable)', 'Lateral Raise (Dumbbell)', 'Close Grip Bench Press (Barbell)', 'Decline Bench Press (Barbell)', 'Bicep Curl (Barbell)', 'Deadlift (Barbell)', '',
  ])('is not there for %s, which no study here compared or where nothing differed', (name) => expect(ids(name)).toEqual([]));

  it('has its study, and a short line that fits a phone', () => {
    const notes = LIBRARY.flatMap(({ name }) => variantNotes(name));
    expect(new Set(notes.map(({ id }) => id)).size).toBe(14);
    for (const { short, text, sources } of notes) {
      expect(short.length).toBeLessThanOrEqual(80);
      expect(text.length).toBeGreaterThan(short.length);
      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) expect(SOURCES[source].cite).toMatch(/weeks/);
    }
  });
});
