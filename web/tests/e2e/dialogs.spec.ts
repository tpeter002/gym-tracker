import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addExercise } from './helpers';

// Questions the app asks: where focus starts, and what a stray key does.

const question = (page: Page) => page.getByRole('alertdialog', { name: 'Discard this workout?' });

async function startWorkout(page: Page): Promise<void> {
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');
}

test('asked from the keyboard, a question starts on the answer that changes nothing', async ({ page, browserName }) => {
  await startWorkout(page);
  await page.getByRole('button', { name: 'Discard Workout' }).focus();
  await page.keyboard.press('Enter');
  await expect(question(page)).toBeVisible();
  await expect(question(page).getByRole('button', { name: 'Keep Going' })).toBeFocused();

  // A second Return, as from a key held a moment too long, discards nothing.
  await page.keyboard.press('Enter');
  await expect(question(page)).toBeHidden();
  await expect(page.getByRole('region', { name: 'Bench Press (Barbell)' })).toBeVisible();

  // The destructive answer is still a Tab away.
  await page.getByRole('button', { name: 'Discard Workout' }).focus();
  await page.keyboard.press('Enter');
  // Safari keeps plain Tab for text fields; with Option it stops at buttons too.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab');
  await expect(question(page).getByRole('button', { name: 'Discard Workout' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('button', { name: 'Start Empty Workout' })).toBeVisible();
});

test('asked with a tap, no button is singled out with a focus ring', async ({ page }) => {
  await startWorkout(page);
  await page.getByRole('button', { name: 'Discard Workout' }).click();
  await expect(question(page)).toBeVisible();
  // The question itself has the focus: a screen reader announces it, and nothing is ringed.
  await expect(question(page)).toBeFocused();
  await question(page).getByRole('button', { name: 'Keep Going' }).click();
  await expect(question(page)).toBeHidden();

  // A sheet's first field is focused however it was opened, so the keyboard comes up.
  await page.getByRole('button', { name: 'Add Exercise' }).click();
  await page.getByRole('dialog', { name: 'Add Exercise' }).getByRole('button', { name: 'New exercise' }).click();
  await expect(page.getByRole('dialog', { name: 'New Exercise' }).getByRole('textbox', { name: 'Name' })).toBeFocused();
});
