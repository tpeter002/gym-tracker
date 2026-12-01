import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_EVERY_MS, updateReady, watchForUpdates } from '../../src/lib/updates';
import type { UpdateHost } from '../../src/lib/updates';

// Noticing that a new build has taken over while the app was open, and asking for one.

/** A browser as far as `watchForUpdates` sees it, with handles to steer it. */
function browser({ controlled }: { controlled: boolean }) {
  const listeners: Record<string, () => void> = {};
  const listen = (type: string, listener: unknown) => { listeners[type] = listener as () => void; };
  const page = { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: listen };
  const clock = { now: 1_000_000 };
  const update = vi.fn(async () => undefined);
  const host = {
    workers: { controller: controlled ? ({} as ServiceWorker) : null, addEventListener: listen },
    page,
    now: () => clock.now,
  } as unknown as UpdateHost;
  return {
    host, update, clock, page,
    registration: Promise.resolve({ update } as unknown as ServiceWorkerRegistration),
    /** A new worker takes over the page. */
    takeOver: () => listeners.controllerchange(),
    /** The app goes to the background, or comes to the front. */
    show: async (state: DocumentVisibilityState) => {
      page.visibilityState = state;
      listeners.visibilitychange();
      await Promise.resolve(); // the registration is waited for before it is asked
      await Promise.resolve();
    },
  };
}

beforeEach(() => updateReady.set(false));

describe('a new version', () => {
  it('is announced when the worker changes under a page that had one', () => {
    const { host, registration, takeOver } = browser({ controlled: true });
    watchForUpdates(registration, host);
    expect(updateReady.get()).toBe(false);
    takeOver();
    expect(updateReady.get()).toBe(true);
  });

  it('is not what the first worker of a first visit is', () => {
    const { host, registration, takeOver } = browser({ controlled: false });
    watchForUpdates(registration, host);
    takeOver();
    expect(updateReady.get()).toBe(false);
  });
});

describe('an app that stays open', () => {
  it('asks for a new version when it comes back to the front, at most once an hour', async () => {
    const { host, registration, update, clock, show } = browser({ controlled: true });
    watchForUpdates(registration, host);

    // Just opened: the browser has looked a moment ago by itself.
    await show('hidden');
    await show('visible');
    expect(update).not.toHaveBeenCalled();

    clock.now += CHECK_EVERY_MS;
    await show('hidden'); // going away is no reason to ask
    expect(update).not.toHaveBeenCalled();
    await show('visible');
    expect(update).toHaveBeenCalledTimes(1);

    clock.now += CHECK_EVERY_MS - 1;
    await show('hidden');
    await show('visible');
    expect(update).toHaveBeenCalledTimes(1);
    clock.now += 1;
    await show('hidden');
    await show('visible');
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('is not troubled by a check that fails, or a worker that never registered', async () => {
    const offline = browser({ controlled: true });
    offline.update.mockRejectedValue(new Error('offline'));
    watchForUpdates(offline.registration, offline.host);
    offline.clock.now += CHECK_EVERY_MS;
    await offline.show('visible');
    expect(offline.update).toHaveBeenCalledTimes(1);

    const refused = browser({ controlled: false });
    const registration = Promise.reject(new Error('SecurityError'));
    registration.catch(() => undefined);
    watchForUpdates(registration, refused.host);
    refused.clock.now += CHECK_EVERY_MS;
    await refused.show('visible'); // nothing to ask, and nothing thrown
    expect(updateReady.get()).toBe(false);
  });
});
