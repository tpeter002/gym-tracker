import { beforeEach, describe, expect, it } from 'vitest';
import { exportBackup, parseBackup } from '../../src/lib/backup';
import { applyChanges, cloudView, readRemote, recordKey } from '../../src/lib/cloud/records';
import { saveExercise, seedLibrary } from '../../src/lib/exercises';
import { extendRest, fmtRest, rest, REST_CHOICES, restFor, restLeft, setExerciseRest, skipRest, startRest } from '../../src/lib/rest';
import { defaultSettings, emptyState, normalizeSettings } from '../../src/lib/types';
import type { AppState } from '../../src/lib/types';

// The rest between sets: when it starts, how long is left, and the settings behind it.

const NOW = 1_795_800_000_000;
const two = { restSeconds: 120, restSound: false };

beforeEach(() => skipRest());

describe('the rest timer', () => {
  it('starts for as long as the settings say, and counts down like a clock is read', () => {
    startRest(two, NOW);
    const running = rest.get()!;
    expect(running.endsAt).toBe(NOW + 120_000);
    expect(restLeft(running, NOW)).toBe(120);
    expect(restLeft(running, NOW + 400)).toBe(120); // "2:00" until a whole second has gone
    expect(restLeft(running, NOW + 1000)).toBe(119);
    expect(restLeft(running, NOW + 119_500)).toBe(1);
    expect(restLeft(running, NOW + 120_000)).toBe(0);
    expect(restLeft(running, NOW + 500_000)).toBe(0); // over is over, never minus
  });

  it('does not start when it is switched off', () => {
    startRest({ restSeconds: 0, restSound: true }, NOW);
    expect(rest.get()).toBeNull();
  });

  it('starts over when another set is ticked', () => {
    startRest(two, NOW);
    startRest({ restSeconds: 45, restSound: false }, NOW + 60_000);
    expect(rest.get()).toEqual({ endsAt: NOW + 105_000 });
  });

  it('can be made longer; one that is already over starts again from now', () => {
    startRest(two, NOW);
    extendRest(two, 30, NOW + 10_000);
    expect(restLeft(rest.get()!, NOW + 10_000)).toBe(140);

    extendRest(two, 30, NOW + 600_000); // long over
    expect(restLeft(rest.get()!, NOW + 600_000)).toBe(30);
  });

  it('can be skipped, after which there is nothing to extend', () => {
    startRest(two, NOW);
    skipRest();
    expect(rest.get()).toBeNull();
    extendRest(two, 30, NOW);
    expect(rest.get()).toBeNull();
  });

  it('is written minutes:seconds', () => {
    expect([0, 5, 45, 60, 90, 120, 300, 605].map(fmtRest)).toEqual(['0:00', '0:05', '0:45', '1:00', '1:30', '2:00', '5:00', '10:05']);
    expect(fmtRest(-3)).toBe('0:00');
  });
});

describe('its settings', () => {
  it('start at three minutes, five after compound lifts, with the sound on', () => {
    expect(defaultSettings()).toMatchObject({ restSeconds: 180, compoundRestSeconds: 300, restSound: true });
    expect(REST_CHOICES).toEqual(expect.arrayContaining([180, 300]));
    expect(REST_CHOICES[0]).toBe(0); // "Off" is one of the choices
  });

  it('are on for settings saved before the timer existed', () => {
    expect(normalizeSettings({ unit: 'lb' })).toMatchObject({ restSeconds: 180, compoundRestSeconds: 300, restSound: true });
  });

  it('move on from the old two minutes, but not from a length someone chose', () => {
    const read = (stored: object) => {
      const { restSeconds, compoundRestSeconds } = normalizeSettings(stored);
      return [restSeconds, compoundRestSeconds];
    };
    expect(read({ restSeconds: 120 })).toEqual([180, 300]); // the default from before there were two
    expect(read({ restSeconds: 90 })).toEqual([90, 90]); // it went for every lift, and still does
    expect(read({ restSeconds: 0 })).toEqual([0, 300]); // off, with a length for when it is switched on
    expect(read({ restSeconds: 120, compoundRestSeconds: 240 })).toEqual([120, 240]); // two minutes chosen since
    expect(read({ restSeconds: 60, compoundRestSeconds: 'long' })).toEqual([60, 60]);
  });

  it('keep what was chosen, including off and silent', () => {
    expect(normalizeSettings({ restSeconds: 0, restSound: false })).toMatchObject({ restSeconds: 0, restSound: false });
    expect(normalizeSettings({ restSeconds: 45.4 }).restSeconds).toBe(45);
  });

  it('read nonsense as the usual length', () => {
    for (const stored of ['90', -5, 1e9, Number.NaN, null]) {
      expect(normalizeSettings({ restSeconds: stored }).restSeconds).toBe(180);
    }
    expect(normalizeSettings({ restSound: 'no' }).restSound).toBe(true);
  });
});

describe('an exercise with a rest length of its own', () => {
  function library(): { state: AppState; squat: AppState['exercises'][number]; curl: AppState['exercises'][number] } {
    const state = emptyState();
    seedLibrary(state);
    const named = (name: string) => state.exercises.find((exercise) => exercise.name === name)!;
    return { state, squat: named('Squat (Barbell)'), curl: named('Bicep Curl (Dumbbell)') };
  }

  it('rests as long as Settings say until it is given one', () => {
    const { state, squat, curl } = library();
    expect('restSeconds' in squat).toBe(false);
    expect(restFor(squat, state.settings)).toBe(300); // a compound lift
    expect(restFor(curl, state.settings)).toBe(180);
    Object.assign(state.settings, { restSeconds: 90, compoundRestSeconds: 240 });
    expect(restFor(squat, state.settings)).toBe(240);
    expect(restFor(curl, state.settings)).toBe(90);
    expect(restFor(undefined, state.settings)).toBe(90); // an exercise deleted since
    state.settings.restSeconds = 0; // off is off for all of them
    expect(restFor(squat, state.settings)).toBe(0);
  });

  it('keeps its own length whatever Settings say, and none at all when that is 0', () => {
    const { state, squat, curl } = library();
    setExerciseRest(state, squat.id, 240);
    setExerciseRest(state, curl.id, 0);
    expect(restFor(squat, state.settings)).toBe(240);
    expect(restFor(curl, state.settings)).toBe(0);
    state.settings.restSeconds = 0; // the timer switched off: the exercise that asked for one still gets it
    expect(restFor(squat, state.settings)).toBe(240);
  });

  it('goes back to what Settings say when its own is taken away', () => {
    const { state, squat } = library();
    setExerciseRest(state, squat.id, 240);
    setExerciseRest(state, squat.id, null);
    expect('restSeconds' in squat).toBe(false);
    expect(restFor(squat, state.settings)).toBe(300);
    setExerciseRest(state, 'no-such-exercise', 60); // nothing to give it to
    setExerciseRest(state, squat.id, 44.6);
    expect(squat.restSeconds).toBe(45);
  });

  it('starts a rest of that length, with the sound set for its end', () => {
    startRest(two, NOW, 240);
    expect(restLeft(rest.get()!, NOW)).toBe(240);
    skipRest();
    startRest(two, NOW, 0); // an exercise that wants none
    expect(rest.get()).toBeNull();
    startRest({ restSeconds: 0, restSound: false }, NOW, 45); // the timer is off, this exercise's is not
    expect(restLeft(rest.get()!, NOW)).toBe(45);
  });

  it('keeps its length through an edit of the exercise', () => {
    const { state, squat } = library();
    setExerciseRest(state, squat.id, 240);
    saveExercise(state, { name: 'Squat (Barbell)', muscle: 'quads', equipment: 'barbell', notes: 'Brace.', videoURL: '' }, squat.id);
    expect(squat.restSeconds).toBe(240);
  });

  it('travels in a backup, and only as a sensible length', () => {
    const { state, squat, curl } = library();
    setExerciseRest(state, squat.id, 240);
    setExerciseRest(state, curl.id, 0);
    const restored = parseBackup(exportBackup(state)).state;
    expect(restored.exercises).toEqual(state.exercises);
    expect(restored.exercises.find((exercise) => exercise.id === curl.id)!.restSeconds).toBe(0);

    const file = JSON.parse(exportBackup(state)) as { data: { exercises: Record<string, unknown>[] } };
    const lengths = ['90', -5, 1e9, null, Number.NaN, 61.4];
    lengths.forEach((length, index) => { file.data.exercises[index].restSeconds = length; });
    const read = parseBackup(JSON.stringify(file)).state.exercises.slice(0, lengths.length);
    expect(read.map((exercise) => exercise.restSeconds)).toEqual([undefined, undefined, undefined, undefined, undefined, 61]);
    expect('restSeconds' in read[0]).toBe(false);
  });

  it('follows the exercise to an account and back', () => {
    const { state, squat } = library();
    setExerciseRest(state, squat.id, 240);
    const key = recordKey('exercises', squat.id);
    const change = readRemote({ key, kind: 'exercises', payload: cloudView(state).get(key)!, deleted: false, format: 1, at: 1 })!;
    const other = library().state;
    applyChanges(other, [change]);
    expect(other.exercises.find((exercise) => exercise.id === squat.id)!.restSeconds).toBe(240);
  });
});
