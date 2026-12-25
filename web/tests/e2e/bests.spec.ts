import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { RANK_SETTLE_MS, RANK_UP_SHOWN_MS } from '../../src/lib/timing';
import { addExercise, seed } from './helpers';

// Personal bests: a set that beats everything before it is celebrated on the spot,
// and marked on the finished workout's page.

const notice = (page: Page) => page.getByRole('status').filter({ hasText: /yet/ });
const rankUp = (page: Page) => page.getByRole('status').filter({ hasText: /Rank up|First rank/ });

async function logSet(page: Page, exercise: string, weight: string, reps: string, row: number): Promise<void> {
  const section = page.getByRole('region', { name: exercise });
  await section.getByLabel('Weight').nth(row).fill(weight);
  await section.getByLabel('Reps').nth(row).fill(reps);
  await section.getByRole('button', { name: 'Mark set as done' }).first().click();
}

/** Nothing is being celebrated a moment after the last change. Looked at once: it would leave by itself anyway. */
async function expectNoNotice(page: Page): Promise<void> {
  await page.waitForTimeout(RANK_SETTLE_MS + 900);
  expect(await notice(page).count()).toBe(0);
}

async function startWorkout(page: Page): Promise<void> {
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
}

test('a set better than any before is celebrated once, and marked on the finished workout', async ({ page }) => {
  test.slow(); // it waits for notices to come and go, twenty seconds of it even on an idle computer
  await seed(page);
  await startWorkout(page);
  // The demo history's best bench press is 87.5 kg × 8.
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');
  await expectNoNotice(page);

  // The same again is not news.
  await logSet(page, 'Bench Press (Barbell)', '87.5', '8', 0);
  await expectNoNotice(page);

  await logSet(page, 'Bench Press (Barbell)', '90', '8', 1);
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toContainText('Best set yet');
  await expect(notice(page)).toContainText('90 kg × 8');
  await expect(notice(page)).toContainText('Bench Press (Barbell)');
  // A tap sends it away — at once, so looked at once.
  await notice(page).getByRole('button').click();
  expect(await notice(page).count()).toBe(0);

  // Heavier than ever, though one rep of it promises less than eight at 90.
  await logSet(page, 'Bench Press (Barbell)', '95', '1', 2);
  await expect(notice(page)).toContainText('Heaviest yet');
  await expect(notice(page)).toContainText('95 kg × 1');
  // It leaves by itself.
  await expect(notice(page)).toHaveCount(0, { timeout: RANK_UP_SHOWN_MS + 3500 });

  // Unticking and ticking the set again is not a second best.
  const bench = page.getByRole('region', { name: 'Bench Press (Barbell)' });
  await bench.getByRole('button', { name: 'Mark set as not done' }).nth(1).click();
  await page.waitForTimeout(RANK_SETTLE_MS + 400);
  await bench.getByRole('button', { name: 'Mark set as done' }).first().click();
  await expectNoNotice(page);

  // Something never done before has nothing to beat.
  await addExercise(page, 'incline bench', 'Incline Bench Press (Barbell)');
  await logSet(page, 'Incline Bench Press (Barbell)', '60', '5', 0);
  await expectNoNotice(page);

  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('alertdialog', { name: 'Finish workout?' }).getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('main').getByRole('link', { name: /Workout/ }).first().click();
  const sets = page.getByRole('region', { name: 'Bench Press (Barbell)', exact: true }).locator('.row.numeric');
  await expect(sets).toHaveText(['187.5 kg × 8', '290 kg × 8Best set', '395 kg × 1Heaviest']);
  await expect(page.getByRole('region', { name: 'Incline Bench Press (Barbell)' })).not.toContainText('Best set');

  // The workout before it had its own, judged by what came before that.
  await page.goto('/#/history');
  await page.getByRole('main').getByRole('link', { name: /Push/ }).first().click();
  await expect(page.getByRole('region', { name: 'Bench Press (Barbell)' }).locator('.row.numeric').first()).toContainText('87.5 kg × 8Best set');
});

test('without weight the best is the most reps', async ({ page }) => {
  await seed(page);
  await startWorkout(page);
  // Nine pull-ups is the most so far.
  await addExercise(page, 'pull up', 'Pull Up Back'); // the row reads "Pull Up Back · Bodyweight"; there are other pull-ups
  const pullUps = page.getByRole('region', { name: 'Pull Up' });
  await pullUps.getByLabel('Reps', { exact: true }).first().fill('9');
  await pullUps.getByRole('button', { name: 'Mark set as done' }).first().click();
  await expectNoNotice(page);
  await pullUps.getByLabel('Reps', { exact: true }).nth(1).fill('11');
  await pullUps.getByRole('button', { name: 'Mark set as done' }).first().click();
  await expect(notice(page)).toContainText('Most reps yet');
  await expect(notice(page)).toContainText('11 reps');
});

test('a set that climbs a rank is told as that, not twice', async ({ page }) => {
  await seed(page);
  await page.goto('/#/ranks');
  await page.getByRole('radiogroup', { name: 'Strength standards' }).getByText('Men', { exact: true }).click();
  await startWorkout(page);
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');

  // 120 kg × 5 is a best set and a rank step at once.
  await logSet(page, 'Bench Press (Barbell)', '120', '5', 0);
  await expect(rankUp(page)).toContainText('Platinum III');
  expect(await notice(page).count()).toBe(0);
  // Nor does the best set follow once the rank has had its moment.
  await expect(rankUp(page)).toHaveCount(0, { timeout: RANK_UP_SHOWN_MS + 3500 });
  await expectNoNotice(page);

  // A better set that stays within the rank step is a best set and no more.
  await logSet(page, 'Bench Press (Barbell)', '120.5', '5', 1);
  await expect(notice(page)).toContainText('Best set yet');
  expect(await rankUp(page).count()).toBe(0);
});

test('correcting a finished workout celebrates nothing', async ({ page }) => {
  await seed(page);
  await page.goto('/#/history');
  await page.getByRole('main').getByRole('link', { name: /Push/ }).first().click();
  await page.getByRole('button', { name: 'Workout options' }).click();
  await page.getByRole('menuitem', { name: 'Edit Workout' }).click();
  await page.getByRole('region', { name: 'Bench Press (Barbell)' }).getByLabel('Weight').first().fill('150');
  await expectNoNotice(page);
});
