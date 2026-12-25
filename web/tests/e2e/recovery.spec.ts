import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockReadings, seed } from './helpers';

// Settings → Garmin readings, and Analysis → Recovery: what the watch measured and what it is said to mean.

const settings = (page: Page) => page.getByRole('region', { name: 'Garmin readings' });

/** Enters a key under Settings and fetches. */
async function connect(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await settings(page).getByLabel('Garmin key').fill('key-made-up');
  await settings(page).getByRole('button', { name: 'Fetch Now' }).click();
  await expect(settings(page).getByText('Fetched.')).toBeVisible();
}

test('readings are fetched with the key from Settings, and Recovery says what they mean', async ({ page }) => {
  const mock = await mockReadings(page);
  await seed(page);

  // Without a key anywhere there is nothing to fetch with.
  await expect(settings(page).getByRole('button', { name: 'Fetch Now' })).toBeDisabled();
  await connect(page);
  expect(mock.requests).toHaveLength(1);
  expect(mock.requests[0].api_key).toBe('key-made-up');
  expect(mock.requests[0].start < mock.requests[0].end).toBe(true);
  await expect(settings(page)).toContainText('42 days');
  await expect(settings(page)).toContainText('Garmin was asked 7 times in the last 24 hours; the analyzer stops at 30');

  await settings(page).getByRole('link', { name: 'Open Recovery' }).click();
  await expect(page.getByRole('heading', { name: 'Recovery', level: 1 })).toBeVisible();

  // What is outside the usual comes first, each line with what it rests on.
  const means = page.getByRole('region', { name: 'What it means' });
  await expect(means.getByRole('heading', { level: 3 })).toHaveText([
    'Several short nights', 'HRV is below your usual range', 'Resting heart rate is raised', 'Regular bedtimes',
  ]);
  await expect(means).toContainText('The last 2 nights were under 6 h 00 min');
  await expect(means).toContainText('The 7-night average is 44 ms');
  await expect(means).toContainText('not as a stop sign');
  await expect(means).toContainText('It is 58 and has been above your usual 50');
  await expect(means.getByText('Thin evidence')).toHaveCount(2); // HRV, which nobody has tested in lifters, and bedtimes, which were only watched
  await expect(means.getByRole('link', { name: 'Plews et al. 2013' })).toHaveAttribute('href', 'https://doi.org/10.1007/s40279-013-0071-8');
  await expect(means.getByRole('link', { name: 'Craven et al. 2022' })).toHaveAttribute('target', '_blank');

  const latest = page.getByRole('region', { name: 'Latest readings' });
  await expect(latest).toContainText('5 h 10 min · score 52');
  await expect(latest).toContainText('23:40–06:40');
  await expect(latest).toContainText('44 ms · Garmin: low');
  await expect(latest).toContainText('58 bpm');
  await expect(latest).toContainText('18–61');
  await expect(latest).toContainText('not a second opinion');

  // The log's own patterns, each saying how sure it is — here mostly that there is too little to say.
  const log = page.getByRole('region', { name: 'In your own log' });
  await expect(log.getByRole('heading', { level: 3 })).toHaveText([
    'Lifting after your shorter nights', 'Lifting after your lower-HRV nights', 'The night after training',
  ]);
  await expect(log).toContainText('needs 5 sessions on each side');
  await expect(log).toContainText('what went together, not what caused what');

  await expect(page.getByRole('group', { name: /^HRV, 7-night average:/ })).toBeVisible();
  await expect(page.getByRole('group', { name: /^Fell asleep at: 23:10 on/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sources' }).getByRole('link').first()).toHaveAttribute('href', /^https:\/\//);

  // Kept in the browser: there again after the app is opened anew, with nothing fetched a second time so soon.
  await page.reload();
  await expect(page.getByRole('region', { name: 'What it means' })).toContainText('HRV is below your usual range');
  await page.waitForLoadState('networkidle');
  expect(mock.requests).toHaveLength(1);

  // And the Analysis tab says it in a line.
  await page.goto('/#/analysis');
  const row = page.getByRole('link', { name: /^Recovery/ });
  await expect(row).toContainText('Several short nights · HRV is below your usual range · Resting heart rate is raised');
  await row.click();
  await expect(page).toHaveURL(/#\/analysis\/recovery$/);
});

test('fetching by hand asks only for the days around the newest one held', async ({ page }) => {
  const mock = await mockReadings(page);
  await connect(page);
  await page.goto('/#/analysis/recovery');
  await page.getByRole('button', { name: 'Fetch readings' }).click();
  await expect.poll(() => mock.requests.length).toBe(2);
  const [first, second] = mock.requests;
  expect(second.end).toBe(first.end);
  expect(second.start > first.start).toBe(true); // not the four months of the first time
});

test('the field for the key comes before the Garmin Connect sign-in, which says it is not needed for readings', async ({ page }) => {
  await mockReadings(page);
  await page.route('**/connections', (route) => route.fulfill({
    json: { strava: { configured: false, connected: false, account: null }, garmin: { configured: true, connected: false, account: null } },
  }));
  await seed(page);
  await page.goto('/#/settings');
  const signIn = page.getByRole('region', { name: 'Garmin Connect' });
  await expect(signIn).toContainText('reading sleep and HRV needs just the key under Garmin readings');
  const key = await settings(page).getByLabel('Garmin key').boundingBox();
  const password = await signIn.getByLabel('Garmin password').boundingBox();
  expect(key!.y).toBeLessThan(password!.y);
});

test('a key Garmin refuses is said to be refused, and nothing is kept', async ({ page }) => {
  const mock = await mockReadings(page);
  mock.answer = { status: 401, json: { detail: "Garmin didn't accept the key. It may have expired: make a new one at connect.garmin.com/app/settings/personalApiToken." } };
  await page.goto('/#/settings');
  await settings(page).getByLabel('Garmin key').fill('key-that-expired');
  await settings(page).getByRole('button', { name: 'Fetch Now' }).click();
  await expect(settings(page).getByRole('status')).toContainText("Garmin didn't accept the key");
  await expect(settings(page)).toContainText('Never');
  await page.goto('/#/analysis/recovery');
  await expect(page.getByRole('heading', { name: 'No Readings Yet' })).toBeVisible();
});

test("the analyzer's own key will do", async ({ page }) => {
  const mock = await mockReadings(page);
  mock.ownKey = true;
  await page.goto('/#/settings');
  await expect(settings(page).getByLabel('Garmin key')).toHaveAttribute('placeholder', "Using the analyzer's key");
  await settings(page).getByRole('button', { name: 'Fetch Now' }).click();
  await expect(settings(page).getByText('Fetched.')).toBeVisible();
  expect(mock.requests[0]).not.toHaveProperty('api_key');
});

test('before anything is set up, Recovery says where to begin', async ({ page }) => {
  await mockReadings(page);
  await page.goto('/#/analysis');
  await expect(page.getByRole('link', { name: /^Recovery/ })).toContainText('Sleep, HRV and resting heart rate from a Garmin watch');
  await page.getByRole('link', { name: /^Recovery/ }).click();
  await expect(page.getByRole('heading', { name: 'No Readings Yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Settings → Garmin readings' }).click();
  await expect(settings(page)).toBeVisible();
});

test('the key and the readings can be removed from the browser', async ({ page }) => {
  await mockReadings(page);
  await connect(page);
  await settings(page).getByRole('button', { name: 'Remove Key and Readings' }).click();
  await page.getByRole('alertdialog', { name: 'Remove the key and the readings?' }).getByRole('button', { name: 'Remove' }).click();
  await expect(settings(page).getByLabel('Garmin key')).toHaveValue('');
  await expect(settings(page)).not.toContainText('42 days');
  await expect(settings(page)).toContainText('Never');

  await page.reload(); // gone from storage too, not only from the screen
  await expect(settings(page).getByLabel('Garmin key')).toHaveValue('');
  await page.goto('/#/analysis/recovery');
  await expect(page.getByRole('heading', { name: 'No Readings Yet' })).toBeVisible();
});

test('a browser that has the app from before readings existed keeps its log and can hold them', async ({ page }) => {
  const mock = await mockReadings(page);
  // The database as the earlier version made it, with a finished workout in it — before any of the app's code runs.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('old-database-made')) return;
    sessionStorage.setItem('old-database-made', '1');
    const request = indexedDB.open('gym-tracker', 1);
    request.onupgradeneeded = () => {
      for (const name of ['exercises', 'workouts', 'bodyWeights', 'videos']) request.result.createObjectStore(name, { keyPath: 'id' });
      request.result.createObjectStore('meta');
      const start = Date.now() - 3 * 86_400_000;
      request.transaction!.objectStore('workouts').put({ id: 'from-before', name: 'Old Push', startedAt: start, endedAt: start + 3_600_000, notes: '', entries: [] });
    };
    // Let go at once: the app is about to open the same database, a version up.
    request.onsuccess = () => request.result.close();
  });
  await page.goto('/#/history');
  await expect(page.getByRole('main').getByRole('link', { name: /Old Push/ })).toBeVisible();

  await connect(page);
  expect(mock.requests).toHaveLength(1);
  await page.reload();
  await expect(settings(page)).toContainText('42 days');
  await page.goto('/#/history');
  await expect(page.getByRole('main').getByRole('link', { name: /Old Push/ })).toBeVisible();
});
