import { describe, expect, it } from 'vitest';
import { guessEquipment, guessMuscle, seedLibrary } from '../../src/lib/exercises';
import {
  applyStrongImport, csvRecords, exportStrongCSV, parseStrongCSV, parseStrongDuration, setCount, strongFilename, StrongFormatError,
} from '../../src/lib/strong';
import { emptyState } from '../../src/lib/types';
import type { AppState, Workout } from '../../src/lib/types';
import { addExercise, finishWorkout, setBothDumbbells, startEmpty } from '../../src/lib/workouts';

const local = (year: number, month: number, day: number, hour: number, minute: number, second: number) =>
  new Date(year, month - 1, day, hour, minute, second).getTime();

describe('Strong CSV parser', () => {
  it('reads the older comma layout', () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
      '2023-03-01 18:05:10,"Push, heavy",1h 5m,"Bench Press (Barbell)",1,80.0,8,0,0,"","felt good",8.5',
      '2023-03-01 18:05:10,"Push, heavy",1h 5m,"Bench Press (Barbell)",2,82.5,6,0,0,"","felt good",',
      '2023-03-01 18:05:10,"Push, heavy",1h 5m,"Plank",1,0,0,0,60,"","felt good",',
      '2023-03-03 07:30:00,"Pull",45m,"Pull Up",1,0,10,0,0,"","",',
    ].join('\n');
    const result = parseStrongCSV(csv);

    expect(result.workouts).toHaveLength(2);
    expect(result.headerUnit).toBeNull();
    const push = result.workouts[0];
    expect(push.name).toBe('Push, heavy');
    expect(push.date).toBe(local(2023, 3, 1, 18, 5, 10));
    expect(push.duration).toBe(3900);
    expect(push.notes).toBe('felt good');
    expect(push.exercises.map((exercise) => exercise.name)).toEqual(['Bench Press (Barbell)', 'Plank']);
    expect(push.exercises[0].sets).toEqual([
      { weight: 80, reps: 8, rpe: 8.5, isWarmup: false },
      { weight: 82.5, reps: 6, rpe: null, isWarmup: false },
    ]);
    // Timed sets keep their seconds in the reps column.
    expect(push.exercises[1].sets).toEqual([{ weight: null, reps: 60, rpe: null, isWarmup: false }]);
    // Bodyweight: weight 0 means "no added weight", not a 0 kg lift.
    expect(result.workouts[1].exercises[0].sets).toEqual([{ weight: null, reps: 10, rpe: null, isWarmup: false }]);
    expect(result.workouts[1].duration).toBe(2700);
  });

  it('reads the newer semicolon layout', () => {
    const csv = [
      'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes',
      '1;2024-05-02 17:45:11;"Legs";3720;"Squat (Barbell)";W;60;5;;;;;',
      '1;2024-05-02 17:45:11;"Legs";3720;"Squat (Barbell)";1;100;5;9;;;;',
      '1;2024-05-02 17:45:11;"Legs";3720;"Squat (Barbell)";Rest Timer;;;;;180;;',
      '1;2024-05-02 17:45:11;"Legs";3720;"Squat (Barbell)";Note;;;;;;"belt on";',
      '1;2024-05-02 17:45:11;"Legs";3720;"Leg Press";1;180,5;12;;;;;',
    ].join('\n');
    const result = parseStrongCSV(csv);

    expect(result.headerUnit).toBe('kg');
    expect(result.workouts).toHaveLength(1);
    const legs = result.workouts[0];
    expect(legs.duration).toBe(3720);
    expect(legs.exercises).toHaveLength(2);
    expect(legs.exercises[0].notes).toBe('belt on');
    expect(legs.exercises[0].sets).toEqual([
      { weight: 60, reps: 5, rpe: null, isWarmup: true },
      { weight: 100, reps: 5, rpe: 9, isWarmup: false },
    ]);
    expect(legs.exercises[1].sets).toEqual([{ weight: 180.5, reps: 12, rpe: null, isWarmup: false }]);
    expect(setCount(result)).toBe(3);
  });

  it('copes with a byte-order mark and Windows line endings', () => {
    const csv = '\uFEFFDate,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps\r\n' +
      '2023-03-01 18:05:10,Push,45m,Bench Press (Barbell),1,80,8\r\n';
    expect(parseStrongCSV(csv).workouts[0].exercises[0].sets).toHaveLength(1);
  });

  it('skips rows without a readable date', () => {
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps',
      'yesterday,Push,45m,Bench Press (Barbell),1,80,8',
      '2023-13-01 18:05:10,Push,45m,Bench Press (Barbell),1,80,8',
      '2023-03-01 18:05:10,Push,45m,Bench Press (Barbell),1,80,8',
    ].join('\n');
    const result = parseStrongCSV(csv);
    expect(result.workouts).toHaveLength(1);
    expect(result.skippedRows).toBe(2);
  });

  it('rejects files that are not Strong exports', () => {
    expect(() => parseStrongCSV('name,email\nA,b@example.com')).toThrow(
      new StrongFormatError("This doesn't look like a Strong export — missing column(s): Date, Exercise Name, Set Order, Weight, Reps."),
    );
    expect(() => parseStrongCSV('')).toThrow(new StrongFormatError('The file is empty.'));
  });

  it('lets quoted fields contain delimiters, quotes and line breaks', () => {
    expect(csvRecords('a,"b,1","say ""hi"""\r\n"two\nlines",x,y\n', ',')).toEqual([
      ['a', 'b,1', 'say "hi"'],
      ['two\nlines', 'x', 'y'],
    ]);
  });

  it('understands the duration formats', () => {
    expect(parseStrongDuration('1h 2m')).toBe(3720);
    expect(parseStrongDuration('45m')).toBe(2700);
    expect(parseStrongDuration('30s')).toBe(30);
    expect(parseStrongDuration('3720')).toBe(3720);
    expect(parseStrongDuration('')).toBeNull();
  });

  it('guesses the muscle from the more specific keyword', () => {
    expect(guessMuscle('Seated Leg Curl (Machine)')).toBe('hamstrings');
    expect(guessMuscle('Hammer Curl (Dumbbell)')).toBe('biceps');
    expect(guessMuscle('Upright Row (Barbell)')).toBe('shoulders');
    expect(guessMuscle('Close Grip Bench Press (Barbell)')).toBe('triceps');
    expect(guessEquipment('Bench Press (Smith Machine)')).toBe('machine');
    expect(guessEquipment('Pull Up')).toBe('other');
  });
});

describe('rows of the newer export without a workout number', () => {
  it('are told apart by their date and name instead of becoming one workout', () => {
    const csv = [
      'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes',
      '7;2024-05-01 18:00:00;Push;3600;Bench Press (Barbell);1;80;8;;;;;',
      ';2024-05-03 18:00:00;Pull;3600;Pull Up;1;;9;;;;;',
      ';2024-05-05 18:00:00;Legs;3600;Squat (Barbell);1;100;5;;;;;',
      ';2024-05-05 18:00:00;Legs;3600;Squat (Barbell);2;100;5;;;;;',
    ].join('\n');
    const result = parseStrongCSV(csv);
    expect(result.workouts.map((workout) => [workout.name, workout.exercises[0].sets.length])).toEqual([['Push', 1], ['Pull', 1], ['Legs', 2]]);
  });
});

describe('exporting in Strong\'s format', () => {
  const START = local(2026, 11, 2, 18, 5, 9);
  const DAY = 86_400_000;

  /** Adds an exercise to a running workout with the given ticked sets: [kg, reps, rpe?, warm-up?]. */
  function log(state: AppState, workoutId: string, name: string, sets: [number | null, number | null, number?, boolean?][]) {
    addExercise(state, workoutId, state.exercises.find((exercise) => exercise.name === name)!.id);
    const entry = state.workouts.find((workout) => workout.id === workoutId)!.entries.at(-1)!;
    entry.sets = sets.map(([weight, reps, rpe, isWarmup], index) =>
      ({ id: `${entry.id}-${index}`, weight, reps, rpe: rpe ?? null, isWarmup: isWarmup === true, isDone: true }));
    return entry;
  }

  /** A push day and, two days later, a pull day — and a third workout still running. */
  function history(): { state: AppState; push: Workout; pull: Workout } {
    const state = emptyState();
    seedLibrary(state);
    const pushId = startEmpty(state, START);
    const push = state.workouts[0];
    push.name = 'Push; "heavy"';
    push.notes = 'Slept badly.\nStill fine.';
    const bench = log(state, pushId, 'Bench Press (Barbell)', [[40, 10, undefined, true], [87.5, 8, 7.5], [87.5, 7]]);
    bench.notes = 'Paused the first rep';
    bench.sets.push({ id: 'unticked', weight: 90, reps: 5, rpe: null, isWarmup: false, isDone: false });
    const press = log(state, pushId, 'Overhead Press (Dumbbell)', [[48, 10]]);
    setBothDumbbells(state, pushId, press.id, true);
    finishWorkout(state, pushId, START + 62 * 60_000 + 400);

    const pullId = startEmpty(state, START + 2 * DAY);
    const pull = state.workouts[1];
    log(state, pullId, 'Pull Up', [[null, 9], [10, 5, 9]]);
    finishWorkout(state, pullId, START + 2 * DAY);
    pull.name = '   '; // finishing names a workout; a restored file may still hold one without

    const runningId = startEmpty(state, START + 4 * DAY);
    log(state, runningId, 'Squat (Barbell)', [[100, 5]]);
    return { state, push, pull };
  }

  it('writes one row per ticked set, oldest workout first, the way Strong lays them out', () => {
    const { state } = history();
    const push = '1;2026-11-02 18:05:09;"Push; ""heavy""";3720;';
    const notes = '"Slept badly.\nStill fine."';
    expect(exportStrongCSV(state)).toBe([
      'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes',
      `${push}"Bench Press (Barbell)";W;40;10;;;;"";${notes}`,
      `${push}"Bench Press (Barbell)";1;87.5;8;7.5;;;"";${notes}`,
      `${push}"Bench Press (Barbell)";2;87.5;7;;;;"";${notes}`,
      `${push}"Bench Press (Barbell)";Note;;;;;;"Paused the first rep";${notes}`,
      // Typed in as the pair, written as one dumbbell, which is how Strong counts.
      `${push}"Overhead Press (Dumbbell)";1;24;10;;;;"";${notes}`,
      // A workout nobody named, with no length; a bodyweight set has no weight.
      '2;2026-11-04 18:05:09;"Workout";;"Pull Up";1;;9;;;;"";""',
      '2;2026-11-04 18:05:09;"Workout";;"Pull Up";2;10;5;9;;;"";""',
      '',
    ].join('\n'));
  });

  it('leaves out the workout still in progress and sets never ticked', () => {
    const { state } = history();
    const text = exportStrongCSV(state);
    expect(text).not.toContain('Squat (Barbell)');
    expect(text).not.toContain(';90;5;');
    expect(exportStrongCSV(emptyState()).trim().split('\n')).toHaveLength(1); // the header alone
  });

  it('writes pounds when asked, and says so in the header', () => {
    const { state } = history();
    const [header, warmUp] = exportStrongCSV(state, 'lb').split('\n');
    expect(header).toContain(';Weight (lbs);');
    expect(warmUp).toContain(';W;88.18;10;'); // 40 kg
    state.settings.unit = 'lb';
    expect(exportStrongCSV(state).split('\n')[0]).toContain(';Weight (lbs);'); // the app's own unit unless told
  });

  it('is read back by the importer as the same history', () => {
    const { state, push, pull } = history();
    for (const unit of ['kg', 'lb'] as const) {
      const parsed = parseStrongCSV(exportStrongCSV(state, unit));
      expect(parsed.headerUnit).toBe(unit);
      expect(parsed.skippedRows).toBe(0);

      const restored = emptyState();
      seedLibrary(restored);
      const summary = applyStrongImport(restored, parsed, unit);
      expect(summary).toEqual({ workouts: 2, sets: 6, newExercises: 0, alreadyImported: 0 });
      const [first, second] = restored.workouts;
      expect(first).toMatchObject({ name: push.name, startedAt: START, endedAt: START + 3_720_000, notes: push.notes });
      expect(second).toMatchObject({ name: 'Workout', startedAt: pull.startedAt, endedAt: pull.startedAt, notes: '' });
      expect(first.entries.map((entry) => [entry.exerciseName, entry.notes])).toEqual([
        ['Bench Press (Barbell)', 'Paused the first rep'], ['Overhead Press (Dumbbell)', ''],
      ]);
      const sets = restored.workouts.flatMap((workout) => workout.entries.flatMap((entry) => entry.sets));
      // To a tenth of a kilogram: pounds are written with two decimals.
      expect(sets.map((set) => [set.weight === null ? null : Math.round(set.weight * 10) / 10, set.reps, set.rpe, set.isWarmup])).toEqual([
        [40, 10, null, true], [87.5, 8, 7.5, false], [87.5, 7, null, false], [24, 10, null, false], [null, 9, null, false], [10, 5, 9, false],
      ]);
      // And importing the same file into the log it came from adds nothing.
      expect(applyStrongImport(state, parsed, unit)).toMatchObject({ workouts: 0, alreadyImported: 2 });
    }
  });

  it('names its file after the day', () => {
    expect(strongFilename(local(2026, 12, 1, 9, 0, 0))).toBe('gym-tracker-strong-2026-12-01.csv');
  });
});
