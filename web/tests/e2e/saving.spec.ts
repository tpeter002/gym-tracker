import { expect, test } from '@playwright/test';

// A phone puts a page away without warning: what was changed a moment before must be on disk already.

test('a change made the moment before the page goes away is kept', async ({ page }) => {
  await page.goto('/#/settings');
  const unit = page.getByRole('radiogroup', { name: 'Weight unit' });
  // Several times over: a write that only sometimes loses the race would slip through a single try.
  for (let round = 0; round < 10; round++) {
    const choice = round % 2 === 0 ? 'lb' : 'kg';
    await unit.getByText(choice, { exact: true }).click();
    await page.reload(); // straight away, with nothing in between to give the write time
    await expect(unit.getByRole('radio', { name: choice })).toBeChecked();
  }
});
