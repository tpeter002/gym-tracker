import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addExercise, seed } from './helpers';

// The plate calculator: in a barbell exercise's menu, which plates go on each end of the bar.

const calculator = (page: Page) => page.getByRole('dialog', { name: 'Plate Calculator' });
const eachSide = (page: Page) => calculator(page).getByRole('region', { name: 'Each side' });

async function openCalculator(page: Page, exercise: string): Promise<void> {
  await page.getByRole('button', { name: `${exercise} options` }).click();
  await page.getByRole('menuitem', { name: 'Plate Calculator' }).click();
  await expect(calculator(page)).toBeVisible();
}

test('a barbell exercise offers the plates for the set that is up next', async ({ page }) => {
  await seed(page);
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');

  // Nothing typed yet: it starts from last time's first set, 87.5 kg.
  await openCalculator(page, 'Bench Press (Barbell)');
  const weight = calculator(page).getByLabel('Weight on the bar');
  await expect(weight).toHaveValue('87.5');
  await expect(calculator(page).getByRole('radio', { name: '20 kg' })).toBeChecked();
  await expect(eachSide(page)).toContainText('25 + 5 + 2.5 + 1.25');
  await expect(eachSide(page)).toContainText('87.5 kg with the bar.');

  await weight.fill('100');
  await expect(eachSide(page)).toContainText('25 + 15');

  // Another bar, other plates; and the choice is still there the next time.
  await calculator(page).getByRole('radiogroup', { name: 'Bar' }).getByText('15 kg').click();
  await expect(eachSide(page)).toContainText('25 + 15 + 2.5');
  await weight.fill('101');
  await expect(eachSide(page)).toContainText("100 kg is the closest these plates get: 1 kg can't be loaded.");
  await weight.fill('15');
  await expect(eachSide(page)).toContainText('The empty bar.');
  await weight.fill('12');
  await expect(eachSide(page)).toContainText('That is less than the bar itself (15 kg).');
  await calculator(page).getByRole('button', { name: 'Done' }).click();
  await expect(calculator(page)).toBeHidden();

  // It changed nothing in the workout, and now starts from what is typed in.
  const bench = page.getByRole('region', { name: 'Bench Press (Barbell)' });
  await expect(bench.getByLabel('Weight').first()).toHaveValue('');
  await bench.getByLabel('Weight').first().fill('60');
  await openCalculator(page, 'Bench Press (Barbell)');
  await expect(weight).toHaveValue('60');
  await expect(calculator(page).getByRole('radio', { name: '15 kg' })).toBeChecked();
  await expect(eachSide(page)).toContainText('20 + 2.5');
});

test('it is only offered where there is a bar to load', async ({ page }) => {
  await seed(page);
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await addExercise(page, 'leg extension', 'Leg Extension (Machine)');
  await page.getByRole('button', { name: 'Leg Extension (Machine) options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Remove Exercise' })).toBeVisible();
  expect(await page.getByRole('menuitem', { name: 'Plate Calculator' }).count()).toBe(0);
});

test('in pounds it loads pound plates on a 45 lb bar', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('radiogroup', { name: 'Weight unit' }).getByText('lb').click();
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await addExercise(page, 'squat', 'Squat (Barbell)');
  await page.getByRole('region', { name: 'Squat (Barbell)' }).getByLabel('Weight').first().fill('225');

  await openCalculator(page, 'Squat (Barbell)');
  await expect(calculator(page).getByLabel('Weight on the bar')).toHaveValue('225');
  await expect(calculator(page).getByRole('radio', { name: '45 lb' })).toBeChecked();
  await expect(eachSide(page)).toContainText('45 + 45');
  await expect(eachSide(page)).toContainText('225 lb with the bar.');
});
