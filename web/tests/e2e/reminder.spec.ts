import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { logAndFinishWorkout, seed } from './helpers';

// The reminder on the Workout tab to download a backup, for a log that lives in one browser only.

const reminder = (page: Page) => page.getByRole('region', { name: 'Backup' });
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The Workout tab as it is drawn now, after the clock was moved. */
async function openHome(page: Page): Promise<void> {
  await page.goto('/#/history');
  await page.goto('/#/');
  await expect(page.getByRole('button', { name: 'Start Empty Workout' })).toBeVisible();
}

/**
 * When this browser's storage says a backup was last made; 0 for never. The
 * app writes after it draws, so a reload straight after a tap can come before
 * the write: the tests wait for this instead of for the screen.
 */
function storedBackupDate(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('gym-tracker');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const settings = await new Promise<{ lastBackupAt?: number } | undefined>((resolve, reject) => {
      const request = database.transaction('meta', 'readonly').objectStore('meta').get('settings');
      request.onsuccess = () => resolve(request.result as { lastBackupAt?: number } | undefined);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return settings?.lastBackupAt ?? 0;
  });
}

/** Looked at once, after a moment in which it would have appeared. */
async function expectNoReminder(page: Page): Promise<void> {
  await page.waitForTimeout(300);
  expect(await reminder(page).count()).toBe(0);
}

test('a workout that has gone two weeks without a backup is said so, until one is downloaded', async ({ page }) => {
  await page.clock.install();
  // Restored from a file a moment ago: that file is the backup.
  await seed(page);
  await logAndFinishWorkout(page);
  await openHome(page);
  await expectNoReminder(page);

  await page.clock.fastForward(14 * DAY + HOUR);
  await openHome(page);
  await expect(reminder(page)).toContainText(/^Backup1 workout since your last backup on \d{1,2} \w{3} \d{4}\./);

  // Later: a week of quiet, then it is back.
  await reminder(page).getByRole('button', { name: 'Remind Me Later' }).click();
  await expect(reminder(page)).toHaveCount(0);
  await page.clock.fastForward(7 * DAY - HOUR);
  await openHome(page);
  await expectNoReminder(page);
  await page.clock.fastForward(2 * HOUR);
  await openHome(page);
  await expect(reminder(page)).toBeVisible();

  const download = page.waitForEvent('download');
  await reminder(page).getByRole('button', { name: 'Download Backup' }).click();
  expect((await download).suggestedFilename()).toMatch(/^gym-tracker-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(reminder(page)).toHaveCount(0);

  // It stays away after the app is opened again, and Settings says when the backup was made.
  await expect.poll(() => storedBackupDate(page)).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start Empty Workout' })).toBeVisible();
  await expectNoReminder(page);
  await page.goto('/#/settings');
  await expect(page.getByRole('button', { name: /^Download Backup/ })).toContainText(/Last: \d{1,2} \w{3} \d{4}/);
});

test('a log that was never backed up says so, and Settings can make the backup too', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByRole('button', { name: /^Download Backup/ })).toContainText('None yet');

  // An imported history is in this browser and nowhere else it knows of.
  const csv = [
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
    '2023-03-01 18:05:10,"Push",1h 5m,"Bench Press (Barbell)",1,100.0,8,0,0,"","",8.5',
    '2023-03-03 07:30:00,"Pull",45m,"Pull Up",1,0,10,0,0,"","",',
  ].join('\n');
  await page.goto('/#/settings/import');
  await page.getByLabel('Strong export file').setInputFiles({ name: 'strong.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Import 2 Workouts' }).click();
  await expect(page.getByRole('status')).toContainText('Imported 2 workouts');

  await openHome(page);
  await expect(reminder(page)).toContainText('2 workouts logged and no backup yet.');

  await page.goto('/#/settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Download Backup/ }).click();
  await download;
  await expect(page.getByRole('button', { name: /^Download Backup/ })).toContainText(/Last: \d{1,2} \w{3} \d{4}/);
  await openHome(page);
  await expectNoReminder(page);
});
