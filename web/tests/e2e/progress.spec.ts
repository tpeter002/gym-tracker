import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exportBackup } from '../../src/lib/backup';
import { seedLibrary } from '../../src/lib/exercises';
import { emptyState } from '../../src/lib/types';
import type { AppState } from '../../src/lib/types';
import { addExercise as addToWorkout, finishWorkout, startEmpty } from '../../src/lib/workouts';
import { addExercise } from './helpers';

// An exercise that has stopped going up says so: on its own page, and in a workout that has it.

const DAY = 86_400_000;

/**
 * Seven weekly sessions, the latest a week ago: bench press the same 80 kg × 8
 * every time, squat a little heavier each week — as a backup file's text.
 */
function sevenWeeks(now = Date.now()): string {
  const state: AppState = emptyState();
  seedLibrary(state);
  const idOf = (name: string) => state.exercises.find((exercise) => exercise.name === name)!.id;
  for (let week = 0; week < 7; week++) {
    const start = now - (7 - week) * 7 * DAY;
    const id = startEmpty(state, start);
    const workout = state.workouts.at(-1)!;
    workout.name = 'Strength';
    for (const [name, weight] of [['Bench Press (Barbell)', 80], ['Squat (Barbell)', 100 + week * 2.5]] as const) {
      addToWorkout(state, id, idOf(name));
      workout.entries.at(-1)!.sets = [0, 1].map((index) =>
        ({ id: `${id}-${name}-${index}`, weight, reps: 8 - index, rpe: null, isWarmup: false, isDone: true }));
    }
    finishWorkout(state, id, start + 3_600_000);
  }
  return exportBackup(state, now);
}

async function restore(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(sevenWeeks()) });
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('Restored 7 workouts from the backup.')).toBeVisible();
}

const standstill = 'No better set in the last 6 sessions';

test("an exercise that has stood still says so on its page; one that moves doesn't", async ({ page }) => {
  await restore(page);
  await page.goto('/#/exercises');
  await page.getByRole('searchbox').fill('bench press barbell');
  await page.getByRole('main').getByRole('link', { name: /^Bench Press \(Barbell\)/ }).click();
  const records = page.getByRole('region', { name: 'Records' });
  await expect(records).toContainText(standstill);
  await expect(records).toContainText(/The last step up was on \d{1,2} \w{3} \d{4}\./);

  await page.goto('/#/exercises');
  await page.getByRole('searchbox').fill('squat barbell');
  await page.getByRole('main').getByRole('link', { name: /^Squat \(Barbell\)/ }).click();
  await expect(page.getByRole('region', { name: 'Records' })).toContainText('Sessions7');
  await expect(page.getByRole('region', { name: 'Records' })).not.toContainText('No better set');
});

test('a workout says it of the exercises in it, until a better set is ticked', async ({ page }) => {
  await restore(page);
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');
  await addExercise(page, 'squat', 'Squat (Barbell)');
  const bench = page.getByRole('region', { name: 'Bench Press (Barbell)' });
  await expect(bench).toContainText(standstill);
  await expect(page.getByRole('region', { name: 'Squat (Barbell)' })).not.toContainText('No better set');

  // The same set once more changes nothing…
  await bench.getByRole('button', { name: 'Mark set as done' }).first().click();
  await expect(bench.getByLabel('Weight').first()).toHaveValue('80');
  await expect(bench).toContainText(standstill);

  // …one more rep does.
  await bench.getByLabel('Weight').nth(1).fill('80');
  await bench.getByLabel('Reps', { exact: true }).nth(1).fill('9');
  await bench.getByRole('button', { name: 'Mark set as done' }).first().click();
  await expect(bench).not.toContainText('No better set');

  // And once the workout is finished, the exercise's page no longer says it either.
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('alertdialog', { name: 'Finish workout?' }).getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('main').getByRole('link', { name: /Workout/ }).first().click();
  await page.getByRole('link', { name: 'Bench Press (Barbell)' }).click();
  await expect(page.getByRole('region', { name: 'Records' })).toContainText('Sessions8');
  await expect(page.getByRole('region', { name: 'Records' })).not.toContainText('No better set');
});
