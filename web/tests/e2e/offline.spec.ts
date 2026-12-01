import { expect, test } from '@playwright/test';

// The service worker is what lets the app open at the gym with no signal.
test.use({ serviceWorkers: 'allow' });

test('opens and saves without a connection after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', "Playwright's WebKit can't take a page offline with a service worker in play");

  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await page.getByLabel('Workout name').fill('Offline session');
  await page.reload();
  await expect(page.getByLabel('Workout name')).toHaveValue('Offline session');
});

test('an app that is open when a new version arrives says so, and reloads into it', async ({ page }) => {
  const news = page.getByRole('status').filter({ hasText: 'A new version of the app is ready.' });

  // The very first visit gets its first worker a moment after the page: that is not news.
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
  await page.waitForTimeout(300);
  expect(await news.count()).toBe(0);

  // Opened again, the page comes from the worker's copy. Something is logged, and the app is left open.
  await page.reload();
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await page.getByLabel('Workout name').fill('Left open');
  await page.getByRole('button', { name: 'Minimize' }).click();
  await page.waitForTimeout(300);
  expect(await news.count()).toBe(0);

  // A new build is a new worker taking over the same pages. Playwright can't put a changed sw.js on the
  // server, so the stand-in is the same worker under another address — which the browser treats as new.
  await page.evaluate(() => navigator.serviceWorker.register('./sw.js?build=next'));
  await expect(news).toBeVisible();

  const reloaded = page.waitForEvent('load');
  await news.getByRole('button', { name: 'Reload' }).click();
  await reloaded;
  // Nothing was lost on the way: the workout in progress is still there. (Whether the news is gone is
  // not looked at: the page registers ./sw.js again, which for this stand-in is one more "new" worker.)
  await page.getByRole('button', { name: /Left open/ }).click();
  await expect(page.getByLabel('Workout name')).toHaveValue('Left open');
});
