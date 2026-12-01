import { signal } from './signal';

// A new build reaches a browser as a new service worker (sw.template.js), which
// takes over at once. A page that is already open goes on running the old
// build's code, though — for days, in an app left open on a Home Screen. This
// notices the change of worker, so the app can offer to reload.

/** True once a newer build than the one on screen has taken over. */
export const updateReady = signal(false);

/** How often an app that stays open asks whether there is a new build, at most. */
export const CHECK_EVERY_MS = 60 * 60 * 1000;

/** The parts of the browser this needs; the tests stand in for them. */
export interface UpdateHost {
  workers: Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'>;
  page: Pick<Document, 'visibilityState' | 'addEventListener'>;
  now: () => number;
}

/**
 * Watches for a new build taking over, and has the browser look for one
 * whenever the app comes back to the front: a browser looks by itself only
 * when a page is opened, which an app left open never is. `registration`
 * resolves once the worker is registered.
 */
export function watchForUpdates(registration: Promise<Pick<ServiceWorkerRegistration, 'update'>>, host: UpdateHost): void {
  // A page that came from the network — the very first visit — gets its first
  // worker a moment later. That is not a new version; a change of worker is.
  const hadWorker = host.workers.controller !== null;
  host.workers.addEventListener('controllerchange', () => {
    if (hadWorker) updateReady.set(true);
  });

  let asked = host.now();
  host.page.addEventListener('visibilitychange', () => {
    if (host.page.visibilityState !== 'visible' || host.now() - asked < CHECK_EVERY_MS) return;
    asked = host.now();
    // Out of reach, or the browser is busy with it already: the next time will do.
    void registration.then((worker) => worker.update()).catch(() => undefined);
  });
}
