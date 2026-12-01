import { produce } from 'immer';
import { DB_NAME, loadState, openDatabase, saveChanges } from './db';
import { seedLibrary } from './exercises';
import { signal, useSignal } from './signal';
import { emptyState } from './types';
import type { AppState } from './types';

// The whole database is held in memory as one immutable value. Changes go
// through `update`, which hands the logic in workouts.ts, videos.ts… a draft
// to modify, then writes whatever records came out different to IndexedDB.

const appState = signal<AppState>(emptyState());

/**
 * ok — changes are being saved. unavailable — the browser gave us no storage
 * (some private windows); nothing outlives the tab. unreadable — there is
 * storage but it couldn't be read; the app runs empty and saves nothing, so
 * what is there stays as it is. failed — the latest write was refused; it is
 * tried again with the next change.
 */
export const storageStatus = signal<'ok' | 'unavailable' | 'unreadable' | 'failed'>('ok');

let database: IDBDatabase | null = null;
/** Which database that is: the one name without an account, one per account with. */
let databaseName = DB_NAME;
let databaseSyncs = false;
/**
 * What the database is known to hold: what was read from it, then each state
 * written in full. A write that failed is made up for from here, so it is not
 * lost for good.
 */
let persisted: AppState = appState.get();
/**
 * What the database will hold once every write handed to it so far has gone
 * through. Each write goes from here to the current state, and is handed over
 * without waiting for the one before: the database runs them in the order they
 * were made, and a phone may put the page away before an earlier one is done.
 */
let handedOver: AppState = persisted;
/** A write is due at the end of the task that is running; changes made until then go along in it. */
let handOverDue = false;
/** Settles once every write asked for so far has gone through, or has failed for good. */
let saving: Promise<void> = Promise.resolve();
let otherTabs: BroadcastChannel | null = null;
let askedToPersist = false;
/** The database was let go of on purpose (signing out); it is not to be opened again. */
let closed = false;
const changeListeners = new Set<(before: AppState, after: AppState) => void>();

export const getState = () => appState.get();
export const useAppState = () => useSignal(appState);

/**
 * Changes the state through a draft and hands back whatever the recipe
 * returns (not a part of the draft: that stops being readable once the change
 * is made).
 */
export function update<T>(recipe: (draft: AppState) => T): T {
  let result!: T;
  // The recipe's return value goes to the caller, never to immer, which would
  // take it for a whole new state: `update((draft) => startRepeat(draft, id))`
  // must not replace everything with an id.
  const after = produce(appState.get(), (draft) => {
    result = recipe(draft);
  });
  commit(after);
  return result;
}

/** Replaces everything, as when restoring a backup. */
export function replaceState(next: AppState): void {
  commit(next);
}

/** Calls `listener` after every change, with the state before and after it. Returns how to stop. */
export function onChange(listener: (before: AppState, after: AppState) => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function commit(after: AppState): void {
  const before = appState.get();
  if (after === before) return;
  appState.set(after);
  save();
  changeListeners.forEach((listener) => listener(before, after));
  // Ask the browser not to evict the data once there is something worth keeping.
  if (!askedToPersist && after.workouts.length > 0) {
    askedToPersist = true;
    void navigator.storage?.persist?.().catch(() => false);
  }
}

/** A write as handed to the database: from what, to what, and how it is going. */
interface Write {
  from: AppState;
  target: AppState;
  attempt: Promise<void>;
}

function save(): void {
  if (!database || handOverDue) return;
  handOverDue = true;
  // As a microtask: at the end of this task, so a burst of changes is one write, yet before anything else gets a turn.
  const handed = Promise.resolve().then(handOver);
  // What came of each write is looked at one at a time, in the order they were made.
  saving = saving.then(async () => {
    const write = await handed;
    if (write) await settle(write);
  });
}

/** Starts writing whatever has changed since the last write was handed over. */
function handOver(): Write | null {
  handOverDue = false;
  const target = appState.get();
  if (!database || target === handedOver) return null;
  const from = handedOver;
  handedOver = target;
  let attempt: Promise<void>;
  try {
    attempt = saveChanges(database, from, target);
  } catch (error) {
    attempt = Promise.reject(error); // a connection that has been closed refuses on the spot
  }
  attempt.catch(() => undefined); // looked at in `settle`, when its turn comes
  return { from, target, attempt };
}

/** Takes note of how a write went, and makes up for it if it — or one it built on — did not go through. */
async function settle({ from, target, attempt }: Write): Promise<void> {
  let refused = false;
  try {
    await attempt;
  } catch {
    refused = true;
  }
  if (!refused && from === persisted) {
    persisted = target;
  } else {
    // Let go of on purpose: opening it again would bring back a database that signing out is deleting.
    if (closed) return;
    // This write failed, or one before it did and this one only added to what is missing.
    // Everything since what the database is known to hold goes in one write.
    const everything = appState.get();
    handedOver = everything;
    if (everything !== persisted) {
      try {
        // A write that went through shows the connection is good. One that was
        // refused may only mean a phone closed the connection of a page it put
        // to sleep: opening it again is worth one try before telling the
        // person nothing was saved.
        if (refused) {
          const reopened = await openDatabase(databaseName, databaseSyncs);
          if (closed) {
            reopened.close();
            return;
          }
          database = reopened;
        }
        if (!database) return; // let go of since this write was made
        await saveChanges(database, persisted, everything);
        persisted = everything;
      } catch {
        // The next write starts over from what the database really holds.
        handedOver = persisted;
        storageStatus.set('failed');
        return;
      }
    }
  }
  storageStatus.set('ok');
  otherTabs?.postMessage('changed');
}

/** Resolves once every change made so far has been written, or has failed to be. */
export const whenSaved = (): Promise<void> => saving;

/** The database in use, for what is kept beside the state (an account's sync memory); null when there is none. */
export const currentDatabase = (): IDBDatabase | null => database;

/**
 * What the database holds once every change made so far is written; null when
 * that failed or there is no database. Read from the disk rather than taken
 * from memory, so it includes what other tabs wrote.
 */
export async function readSaved(): Promise<AppState | null> {
  let waitedFor: Promise<void> | null = null;
  while (waitedFor !== saving) {
    waitedFor = saving;
    await waitedFor; // a change made while waiting queues another write
  }
  if (!database || storageStatus.get() !== 'ok') return null;
  try {
    return await loadState(database);
  } catch {
    return null;
  }
}

/** Takes over what another tab saved. */
async function reload(): Promise<void> {
  if (!database) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    await saving; // what this tab changed is on disk before the disk is read
    const before = appState.get();
    const loaded = await loadState(database);
    // Changed here while reading: what was read lacks it, and putting it on
    // screen would make the change vanish until the next reload.
    if (appState.get() !== before) continue;
    persisted = loaded;
    handedOver = loaded;
    appState.set(loaded);
    return;
  }
}

export interface StoreOptions {
  /** The database to use; an account's own (see cloud/session.ts). */
  name?: string;
  /** Whether that database also keeps an account's sync memory. */
  syncs?: boolean;
  /** false: the built-in exercises are not added yet — an account's own come from the cloud first. */
  seed?: boolean;
}

export async function initStore({ name = DB_NAME, syncs = false, seed = true }: StoreOptions = {}): Promise<void> {
  databaseName = name;
  databaseSyncs = syncs;
  try {
    database = await openDatabase(databaseName, databaseSyncs);
  } catch {
    database = null;
    storageStatus.set('unavailable');
  }
  if (database) {
    try {
      const loaded = await loadState(database);
      persisted = loaded;
      handedOver = loaded;
      appState.set(loaded);
    } catch {
      // Not written to either: whatever is in there is better left alone than overwritten by an empty app.
      database = null;
      storageStatus.set('unreadable');
    }
  }
  if (seed) update(seedLibrary);

  if (database && 'BroadcastChannel' in window) {
    // The same site open in two tabs: pick up what the other one saved.
    otherTabs = new BroadcastChannel(databaseName);
    otherTabs.onmessage = () => void reload().catch(() => undefined);
  }
}

/** Lets go of the database, so it can be deleted (signing out). Nothing is saved after this. */
export function closeStore(): void {
  closed = true;
  otherTabs?.close();
  otherTabs = null;
  database?.close();
  database = null;
}
