import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { exportBackup } from '../../src/lib/backup';
import { seedLibrary } from '../../src/lib/exercises';
import { emptyState } from '../../src/lib/types';
import { mockReadings, seed } from './helpers';

// The Analysis tab: what the log and the watch add up to, area by area.

const DAY = 86_400_000;
const region = (page: Page, name: string) => page.getByRole('region', { name });
const area = (page: Page, name: string) => region(page, 'Areas').getByRole('link', { name: new RegExp(`^${name}`) });

/** Bench pressing every fourth day for sixteen weeks, going up until eight weeks ago — and with five sets then, three since. */
function standstill(now = Date.now()): string {
  const state = emptyState();
  seedLibrary(state);
  const bench = state.exercises.find(({ name }) => name === 'Bench Press (Barbell)')!;
  const odd = { ...bench, id: 'odd', name: 'Lat Pushdown Thing', muscle: 'other' as const, isCustom: true };
  state.exercises.push(odd);
  for (let days = 112; days >= 0; days -= 4) {
    const start = now - days * DAY - 3 * 3_600_000;
    const entry = (exercise: typeof bench, sets: number, weight: number, rpe: number | null) => ({
      id: `${exercise.id}-${days}`, exerciseId: exercise.id, exerciseName: exercise.name, notes: '',
      sets: Array.from({ length: sets }, (_, index) => ({ id: `${exercise.id}-${days}-${index}`, weight, reps: 5, rpe, isWarmup: false, isDone: true })),
    });
    state.workouts.push({
      id: `w${days}`, name: 'Push', startedAt: start, endedAt: start + 3_600_000, notes: '',
      entries: [entry(bench, days >= 56 ? 5 : 3, days >= 56 ? 100 - (days - 56) / 4 : 100, days < 56 ? 10 : null), entry(odd, 2, 30, null)],
    });
  }
  return exportBackup(state, now);
}

async function restore(page: Page, text: string): Promise<void> {
  await page.goto('/#/settings');
  await page.getByLabel('Backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText(/^Restored \d+ workouts from the backup\.$/)).toBeVisible();
}

test('the tab gives every area a line, and leads to its page and back', async ({ page }) => {
  await seed(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Analysis' }).click();
  await expect(page.getByRole('heading', { name: 'Analysis', level: 1 })).toBeVisible();
  await expect(region(page, 'Areas').getByRole('link')).toHaveCount(6);
  await expect(area(page, 'Sets per Muscle')).toContainText('Little work for');
  await expect(area(page, 'Stalled Lifts')).toContainText('No lift has stopped going up');
  await expect(area(page, 'Cardio')).toContainText('Runs, rides and swims from a Garmin watch');
  await expect(region(page, 'Areas')).toContainText("What they don't support is left out");

  for (const name of ['Sets per Muscle', 'Effort', 'Stalled Lifts', 'Body Weight', 'Recovery', 'Cardio']) {
    await area(page, name).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Analysis', level: 1 })).toBeVisible();
  }
});

test('an app that was never used has nothing to warn about', async ({ page }) => {
  await page.goto('/#/analysis');
  await expect(area(page, 'Sets per Muscle')).toContainText('No lifting in the last four weeks');
  await expect(region(page, 'Areas')).not.toContainText('worth a look');
});

test('addresses from before there was an Analysis tab still lead somewhere', async ({ page }) => {
  await page.goto('/#/body');
  await expect(page).toHaveURL(/#\/analysis\/weight$/);
  await page.goto('/#/body/recovery');
  await expect(page).toHaveURL(/#\/analysis\/recovery$/);
  await page.goto('/#/analysis/nonsense');
  await expect(page).toHaveURL(/#\/analysis$/);
});

test('sets are counted for each muscle, help counting half, and a muscle shows its weeks', async ({ page }) => {
  await seed(page);
  await page.goto('/#/analysis/volume');
  await expect(region(page, 'What it means')).toContainText('Muscles grow more the more weekly sets they get');
  const sets = region(page, 'Sets a week');
  // Four weeks of push, pull, legs: benching three sets a week, which are half a set each for the triceps.
  await expect(sets.getByRole('button', { name: /^Chest/ })).toContainText('3');
  await expect(sets.getByRole('button', { name: /^Triceps/ })).toContainText('6'); // three of their own, half of three and of three presses
  await sets.getByRole('button', { name: /^Chest/ }).click();
  await expect(sets.getByRole('button', { name: /^Chest/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(region(page, 'Week by week: Chest').getByRole('img', { name: /^Sets for chest in each of the last 12 weeks/ })).toBeVisible();
  await expect(region(page, 'Sources').getByRole('link', { name: /Pelland/ })).toHaveAttribute('href', /^https:\/\/doi\.org\//);
});

test('a lift counted for no muscle can be filed under the one its name suggests', async ({ page }) => {
  await restore(page, standstill());
  await page.goto('/#/analysis/volume');
  const loose = region(page, 'Counted for no muscle');
  await expect(loose).toContainText('Lat Pushdown Thing');
  await loose.getByRole('button', { name: 'To Back' }).click();
  await expect(loose).toBeHidden();
  await expect(region(page, 'Sets a week').getByRole('button', { name: /^Back/ })).not.toContainText(/^Back0/);
});

test('a stalled lift shows what changed along with it', async ({ page }) => {
  await restore(page, standstill());
  await page.goto('/#/exercises');
  await page.getByRole('searchbox').fill('bench press barbell');
  await page.getByRole('link', { name: /^Bench Press \(Barbell\)/ }).click();
  await page.getByRole('link', { name: /No better set in the last 14 sessions/ }).click();

  await expect(page.getByRole('heading', { name: 'Stalled Lifts', level: 1 })).toBeVisible();
  await expect(region(page, 'What it means')).toContainText('2 lifts have stopped going up');
  await expect(region(page, 'What it means')).toContainText('not what caused it');
  const bench = region(page, 'Bench Press (Barbell)');
  await expect(bench).toContainText('What changed since: fewer sets of it, less work for the muscle and more sets to failure.');
  if (!(await bench.getByText('Sessions with it').isVisible())) await bench.getByText('The 56 days before, and since').click();
  await expect(bench).toContainText('Across 67 studies strength rose with weekly sets');
  await expect(bench).toContainText('0% of sets');
  await expect(bench.getByRole('link', { name: 'Morán-Navarro et al. 2017' })).toBeVisible();
});

test('what sets without an effort count as can be changed, and is kept', async ({ page }) => {
  await restore(page, standstill());
  await page.goto('/#/analysis/effort');
  const means = region(page, 'What it means');
  await expect(means).toContainText('Many sets go to failure');
  await expect(means).toContainText('the rest count as RPE 8.5');
  await page.getByLabel('Sets without an effort count as').selectOption('7');
  await expect(means).toContainText('the rest count as RPE 7');
  await expect(region(page, 'Where sets go to failure').getByRole('link', { name: /Bench Press/ })).toContainText('21 of 21');
  await expect(page.getByRole('img', { name: /^Sets to failure in each of the last 12 weeks/ })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Sets without an effort count as')).toHaveValue('7');
});

test('body weight is read together with strength', async ({ page }) => {
  await seed(page);
  await page.goto('/#/analysis/weight');
  const means = region(page, 'What it means');
  await expect(means.getByRole('heading', { level: 3 }).filter({ hasText: /a week|steady/ })).toBeVisible();
  await expect(region(page, 'Sources').getByRole('link').first()).toBeVisible();
});

test('runs and swims from the watch are set against the guideline and the lifting', async ({ page }) => {
  await mockReadings(page);
  await seed(page);
  await region(page, 'Garmin readings').getByLabel('Garmin key').fill('key-made-up');
  await region(page, 'Garmin readings').getByRole('button', { name: 'Fetch Now' }).click();
  await expect(region(page, 'Garmin readings').getByText('Fetched.')).toBeVisible();

  await page.goto('/#/analysis');
  await area(page, 'Cardio').click();
  const means = region(page, 'What it means');
  // Seven runs of 50 minutes, a vigorous one counting double, and a swim of 30: 380 in four weeks.
  await expect(means).toContainText('Less cardio than advised for health');
  await expect(means).toContainText('about 95 minutes a week');
  await expect(means).toContainText('of 8 activities came within 3 hours of lifting');
  await expect(region(page, 'Last 4 weeks')).toContainText('7 × · 3h 30m · 35 km');
  await expect(region(page, 'Latest')).toContainText('Treadmill run');
  await expect(region(page, 'Latest')).toContainText('Swimming');
  await expect(region(page, 'Latest').getByText('Treadmill run')).toHaveCount(7); // and the lifting it recorded is not among them
  await expect(region(page, 'In your own log')).toContainText('Lifting the day after cardio');

  await page.reload(); // kept in the browser
  await expect(region(page, 'Latest')).toContainText('Swimming');
});
