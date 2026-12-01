import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { seed } from './helpers';

// Settings → Export CSV (Strong Format): the log as a file other apps can read.

test('the log is exported in Strong\'s layout, and the importer reads the file back', async ({ page, browser }) => {
  await page.goto('/#/settings');
  // Nothing to export yet.
  await expect(page.getByRole('button', { name: 'Export CSV (Strong Format)' })).toBeDisabled();

  await seed(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV (Strong Format)' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^gym-tracker-strong-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = await readFile(await saved.path(), 'utf8');
  const lines = text.trim().split('\n');
  expect(lines[0]).toBe('Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes');
  // Twelve demo workouts: four weeks of push (9 sets), pull (9) and legs (8).
  expect(lines).toHaveLength(1 + 4 * (9 + 9 + 8));
  expect(lines[1]).toMatch(/^1;\d{4}-\d{2}-\d{2} 12:00:00;"Push";3720;"Bench Press \(Barbell\)";1;80;8;7\.5;;;"";""$/);

  // Into the log it came from: everything is there already.
  const file = { name: saved.suggestedFilename(), mimeType: 'text/csv', buffer: Buffer.from(text) };
  await page.goto('/#/settings/import');
  await page.getByLabel('Strong export file').setInputFiles(file);
  await page.getByRole('button', { name: 'Import 12 Workouts' }).click();
  await expect(page.getByRole('status')).toContainText('Imported 0 workouts and 0 sets');
  await expect(page.getByText('12 workouts were already here and were skipped.')).toBeVisible();

  // Into an empty browser: the whole history arrives, with the unit read from the file.
  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto('/#/settings/import');
  await other.getByLabel('Strong export file').setInputFiles(file);
  await expect(other.getByRole('region', { name: 'Found in the file' })).toContainText('Sets104');
  expect(await other.getByRole('radiogroup', { name: 'Weights in the file are in' }).count()).toBe(0);
  await other.getByRole('button', { name: 'Import 12 Workouts' }).click();
  await expect(other.getByRole('status')).toContainText('Imported 12 workouts and 104 sets');
  await other.goto('/#/history');
  await expect(other.getByRole('main').getByRole('link', { name: /Legs/ })).toHaveCount(4);
  await context.close();
});
