import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addExercise, demoBackup } from './helpers';

// History's calendar: the days that were trained, a tap away from their workouts, and workouts per week.

/** A Sunday evening; the demo history then has trained on 2, 4, 6, 9, 11, 13, 16, 18 and 20 December. */
const NOW = new Date(2026, 11, 20, 18, 0).getTime();

const calendar = (page: Page) => page.getByRole('region', { name: 'Calendar' });
const trainedDays = (page: Page) => calendar(page).locator('button.calendar-day');

/** The demo history as of NOW, with the page's clock stopped there. */
async function openHistory(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.goto('/#/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(demoBackup(NOW)) });
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('Restored 12 workouts from the backup.')).toBeVisible();
  await page.goto('/#/history');
}

test('the month shows the days that were trained, and a tap opens that day\'s workout', async ({ page }) => {
  await openHistory(page);
  await expect(calendar(page).getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await expect(trainedDays(page)).toHaveText(['2', '4', '6', '9', '11', '13', '16', '18', '20']);
  await expect(calendar(page)).toContainText('9 workouts in December 2026.');
  await expect(calendar(page).getByRole('button', { name: 'Sunday 13 December: Legs' })).toBeVisible();
  // Today is marked as today; a day without a workout is no button.
  await expect(calendar(page).locator('[aria-current="date"]')).toHaveText('20');
  await expect(calendar(page).getByText('19', { exact: true })).toBeVisible();
  await expect(calendar(page).getByRole('button', { name: /19 December/ })).toHaveCount(0);

  await calendar(page).getByRole('button', { name: 'Friday 11 December: Pull' }).click();
  await expect(page.getByRole('heading', { name: 'Pull', level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Date11 Dec 2026');
});

test('it steps back as far as the log goes, and no further forward than this month', async ({ page }) => {
  await openHistory(page);
  const previous = calendar(page).getByRole('button', { name: 'Previous month' });
  const next = calendar(page).getByRole('button', { name: 'Next month' });
  await expect(next).toBeDisabled();

  await previous.click();
  await expect(calendar(page).getByRole('heading', { name: 'November 2026' })).toBeVisible();
  await expect(trainedDays(page)).toHaveText(['25', '27', '29']);
  await expect(calendar(page)).toContainText('3 workouts in November 2026.');
  await expect(calendar(page).locator('[aria-current="date"]')).toHaveCount(0);
  await expect(previous).toBeDisabled(); // nothing was logged before November

  await next.click();
  await expect(calendar(page).getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await expect(trainedDays(page)).toHaveCount(9);
});

test('a day with two workouts lists them both', async ({ page }) => {
  await openHistory(page);
  // A second workout today, after the demo's Legs.
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await page.getByLabel('Workout name').fill('Evening run-through');
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');
  await page.getByRole('region', { name: 'Bench Press (Barbell)' }).getByRole('button', { name: 'Mark set as done' }).first().click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('alertdialog', { name: 'Finish workout?' }).getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(/#\/history$/);

  const today = calendar(page).getByRole('button', { name: 'Sunday 20 December: Legs, Evening run-through' });
  await expect(today).toHaveText('202'); // the day, and how many
  await today.click();
  const day = page.getByRole('dialog', { name: '20 Dec 2026' });
  await expect(day.getByRole('link')).toHaveText([/^Legs/, /^Evening run-through/]);
  await day.getByRole('link', { name: /Evening run-through/ }).click();
  await expect(page.getByRole('heading', { name: 'Evening run-through', level: 1 })).toBeVisible();
});

test('workouts per week are drawn for the last twelve weeks', async ({ page }) => {
  await openHistory(page);
  // The demo history: three a week for the four weeks that end today, a Sunday.
  await expect(page.getByRole('img', { name: 'Workouts in each of the last twelve weeks, oldest first: 0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Workouts per week' })).toContainText('This week');
});

test('an empty log has no calendar', async ({ page }) => {
  await page.goto('/#/history');
  await expect(page.getByRole('heading', { name: 'No Workouts Yet' })).toBeVisible();
  await expect(calendar(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Workouts per week' })).toHaveCount(0);
});
