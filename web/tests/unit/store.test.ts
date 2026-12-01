import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../../src/lib/types';

// The store's dealings with the database, with the database itself replaced:
// what gets written, in what order, and what happens when a write is refused.

const db = vi.hoisted(() => ({
  DB_NAME: 'gym-tracker',
  openDatabase: vi.fn(),
  loadState: vi.fn(),
  saveChanges: vi.fn(),
}));
vi.mock('../../src/lib/db', () => db);

/** A fresh copy of the store for each test: it keeps its state in module variables. */
async function freshStore() {
  vi.resetModules();
  const store = await import('../../src/lib/store');
  const { emptyState } = await import('../../src/lib/types');
  return { ...store, emptyState };
}

const startWorkout = (name: string) => (draft: AppState) => {
  draft.workouts.push({ id: name, name, startedAt: 1, endedAt: 2, notes: '', entries: [] });
};
const names = (state: AppState) => state.workouts.map((workout) => workout.name);

beforeEach(() => {
  vi.stubGlobal('window', {}); // no BroadcastChannel: one tab
  db.openDatabase.mockReset().mockResolvedValue({ name: 'the database' });
  db.loadState.mockReset();
  db.saveChanges.mockReset().mockResolvedValue(undefined);
});

describe('saving', () => {
  it('writes each change against what the database holds, in order', async () => {
    const { initStore, update, whenSaved, getState, emptyState } = await freshStore();
    const stored = { ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 };
    db.loadState.mockResolvedValue(stored);
    await initStore();
    expect(getState()).toBe(stored); // nothing to seed, so nothing to write yet
    expect(db.saveChanges).not.toHaveBeenCalled();

    update(startWorkout('Push'));
    await whenSaved();
    update(startWorkout('Pull'));
    await whenSaved();

    expect(db.saveChanges).toHaveBeenCalledTimes(2);
    const [first, second] = db.saveChanges.mock.calls;
    expect(first[1]).toBe(stored);
    expect(names(first[2])).toEqual(['Push']);
    expect(second[1]).toBe(first[2]); // the second write starts from what the first one left
    expect(names(second[2])).toEqual(['Push', 'Pull']);
  });

  it('takes changes made in a burst along in one write', async () => {
    const { initStore, update, whenSaved, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore();

    update(startWorkout('Push'));
    update(startWorkout('Pull'));
    update(startWorkout('Legs'));
    await whenSaved();

    expect(db.saveChanges).toHaveBeenCalledTimes(1);
    expect(names(db.saveChanges.mock.calls[0][2])).toEqual(['Push', 'Pull', 'Legs']);
  });

  it('makes up for a refused write with the next one, and says so only while it is true', async () => {
    const { initStore, update, whenSaved, storageStatus, emptyState } = await freshStore();
    const stored = { ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 };
    db.loadState.mockResolvedValue(stored);
    await initStore();

    db.saveChanges.mockRejectedValue(new Error('QuotaExceededError'));
    update(startWorkout('Push'));
    await whenSaved();
    expect(storageStatus.get()).toBe('failed');
    expect(db.openDatabase).toHaveBeenCalledTimes(2); // the connection was opened again for one more try

    db.saveChanges.mockClear().mockResolvedValue(undefined);
    update(startWorkout('Pull'));
    await whenSaved();
    // Written from what the database really holds, so the workout that failed to save goes along now.
    expect(db.saveChanges).toHaveBeenCalledTimes(1);
    expect(db.saveChanges.mock.calls[0][1]).toBe(stored);
    expect(names(db.saveChanges.mock.calls[0][2])).toEqual(['Push', 'Pull']);
    expect(storageStatus.get()).toBe('ok');
  });

  it('gets through when only the connection had gone stale', async () => {
    const { initStore, update, whenSaved, storageStatus, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore();
    const reopened = { name: 'a new connection' };
    db.openDatabase.mockResolvedValue(reopened);
    db.saveChanges.mockRejectedValueOnce(new Error('InvalidStateError: the connection is closing'));

    update(startWorkout('Push'));
    await whenSaved();

    expect(db.saveChanges).toHaveBeenCalledTimes(2);
    expect(db.saveChanges.mock.calls[1][0]).toBe(reopened);
    expect(storageStatus.get()).toBe('ok');
  });
});

describe('starting up', () => {
  it('runs in memory when the browser gives no storage', async () => {
    const { initStore, update, whenSaved, storageStatus, getState } = await freshStore();
    db.openDatabase.mockRejectedValue(new Error('SecurityError'));
    await initStore();
    expect(storageStatus.get()).toBe('unavailable');
    expect(getState().exercises.length).toBeGreaterThan(190); // the built-in list is there all the same

    update(startWorkout('Push'));
    await whenSaved();
    expect(db.saveChanges).not.toHaveBeenCalled();
  });

  it('leaves storage it cannot read alone rather than writing an empty app over it', async () => {
    const { initStore, update, whenSaved, storageStatus } = await freshStore();
    db.loadState.mockRejectedValue(new Error('UnknownError'));
    await initStore();
    expect(storageStatus.get()).toBe('unreadable');

    update(startWorkout('Push'));
    await whenSaved();
    expect(db.saveChanges).not.toHaveBeenCalled();
  });
});

describe('a change', () => {
  it('hands back what its recipe returns, and never mistakes that for a new state', async () => {
    const { initStore, update, getState, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore();

    expect(update((draft) => { draft.workouts.push({ id: 'w', name: 'Push', startedAt: 1, endedAt: 2, notes: '', entries: [] }); return 'w'; })).toBe('w');
    expect(names(getState())).toEqual(['Push']);
    // A recipe that only reports something changes nothing.
    const before = getState();
    expect(update((draft) => draft.workouts.length)).toBe(1);
    expect(update(() => null)).toBeNull();
    expect(getState()).toBe(before);
  });
});

describe('for an account', () => {
  it("opens the account's own database, with room for its sync memory, and leaves the built-in list for later", async () => {
    const { initStore, getState, currentDatabase } = await freshStore();
    db.loadState.mockImplementation(async () => (await import('../../src/lib/types')).emptyState());
    await initStore({ name: 'gym-tracker-abc', syncs: true, seed: false });
    expect(db.openDatabase).toHaveBeenCalledWith('gym-tracker-abc', true);
    expect(getState().exercises).toEqual([]); // the account's exercises come from the cloud first
    expect(currentDatabase()).toEqual({ name: 'the database' });
  });

  it('reopens that same database when the connection has gone stale', async () => {
    const { initStore, update, whenSaved, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore({ name: 'gym-tracker-abc', syncs: true, seed: false });
    db.saveChanges.mockRejectedValueOnce(new Error('InvalidStateError'));
    update(startWorkout('Push'));
    await whenSaved();
    expect(db.openDatabase).toHaveBeenLastCalledWith('gym-tracker-abc', true);
  });

  it('tells a listener about every change, with the state before and after', async () => {
    const { initStore, update, onChange, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore();
    const seen: [string[], string[]][] = [];
    const stop = onChange((before, after) => seen.push([names(before), names(after)]));

    update(startWorkout('Push'));
    update(() => undefined); // changes nothing: not news
    update(startWorkout('Pull'));
    expect(seen).toEqual([[[], ['Push']], [['Push'], ['Push', 'Pull']]]);

    stop();
    update(startWorkout('Legs'));
    expect(seen).toHaveLength(2);
  });

  it('reads back what the database holds once everything is written — not what is in memory', async () => {
    const { initStore, update, readSaved, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore();
    const onDisk = { ...emptyState(), libraryVersion: 7 }; // what another tab left there
    db.loadState.mockResolvedValue(onDisk);

    update(startWorkout('Push'));
    const order: string[] = [];
    db.saveChanges.mockImplementation(async () => { order.push('saved'); });
    db.loadState.mockImplementation(async () => { order.push('read'); return onDisk; });
    update(startWorkout('Pull'));
    expect(await readSaved()).toBe(onDisk);
    expect(order.at(-1)).toBe('read');
    expect(order.slice(0, -1)).toContain('saved'); // the write came first
  });

  it('answers with nothing rather than something stale when the last write failed, or there is no database', async () => {
    const { initStore, update, readSaved, emptyState } = await freshStore();
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore();
    db.saveChanges.mockRejectedValue(new Error('QuotaExceededError'));
    update(startWorkout('Push'));
    expect(await readSaved()).toBeNull();

    const second = await freshStore();
    db.openDatabase.mockRejectedValue(new Error('SecurityError'));
    await second.initStore();
    expect(await second.readSaved()).toBeNull();
  });

  it('saves nothing more once it has let go of the database', async () => {
    const { initStore, update, whenSaved, closeStore, currentDatabase, emptyState } = await freshStore();
    const close = vi.fn();
    db.openDatabase.mockResolvedValue({ name: 'the database', close });
    db.loadState.mockResolvedValue({ ...emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 });
    await initStore({ name: 'gym-tracker-abc', syncs: true, seed: false });
    closeStore();
    expect(close).toHaveBeenCalled();
    expect(currentDatabase()).toBeNull();
    update(startWorkout('Push'));
    await whenSaved();
    expect(db.saveChanges).not.toHaveBeenCalled();
  });
});

describe('a write on its way', () => {
  /** A write the test finishes by hand: as slow as it likes, and able to fail. */
  function slowWrite() {
    let finish!: () => void;
    let fail!: (error: Error) => void;
    const promise = new Promise<void>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    return { promise, finish, fail };
  }
  /** Long enough for whatever was due at the end of the task to have happened. */
  const endOfTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  async function opened() {
    const store = await freshStore();
    const stored = { ...store.emptyState(), exercises: [{ id: 'e1' }] as AppState['exercises'], libraryVersion: 99 };
    db.loadState.mockResolvedValue(stored);
    await store.initStore();
    return { ...store, stored };
  }

  it('does not hold up the next one: each is handed to the database as soon as it is made', async () => {
    const { update, whenSaved, storageStatus, stored } = await opened();
    const first = slowWrite();
    const second = slowWrite();
    db.saveChanges.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    update(startWorkout('Push'));
    await endOfTask();
    expect(db.saveChanges).toHaveBeenCalledTimes(1);
    // The first is still on its way; a page put away now must not take the second with it.
    update(startWorkout('Pull'));
    await endOfTask();
    expect(db.saveChanges).toHaveBeenCalledTimes(2);
    const [one, two] = db.saveChanges.mock.calls;
    expect(one[1]).toBe(stored);
    expect(two[1]).toBe(one[2]); // from what the first will have left, not from what is there yet
    expect(names(two[2])).toEqual(['Push', 'Pull']);

    let settled = false;
    void whenSaved().then(() => { settled = true; });
    first.finish();
    await endOfTask();
    expect(settled).toBe(false); // "saved" means all of it
    second.finish();
    await whenSaved();
    expect(storageStatus.get()).toBe('ok');

    // And the next change builds on both.
    update(startWorkout('Legs'));
    await whenSaved();
    expect(db.saveChanges).toHaveBeenCalledTimes(3);
    expect(db.saveChanges.mock.calls[2][1]).toBe(two[2]);
  });

  it('that fails is made up for together with what was handed over after it', async () => {
    const { update, whenSaved, storageStatus, stored } = await opened();
    const first = slowWrite();
    db.saveChanges.mockReturnValueOnce(first.promise); // the second, and all later ones, go through

    update(startWorkout('Push'));
    await endOfTask();
    update(startWorkout('Pull'));
    await endOfTask();
    expect(db.saveChanges).toHaveBeenCalledTimes(2);

    first.fail(new Error('AbortError'));
    await whenSaved();
    // The second went through, but on top of a write that never arrived: everything since
    // what the database is known to hold is written again, once.
    expect(db.saveChanges).toHaveBeenCalledTimes(3);
    const again = db.saveChanges.mock.calls[2];
    expect(again[1]).toBe(stored);
    expect(names(again[2])).toEqual(['Push', 'Pull']);
    expect(storageStatus.get()).toBe('ok');

    update(startWorkout('Legs'));
    await whenSaved();
    expect(db.saveChanges).toHaveBeenCalledTimes(4);
    expect(db.saveChanges.mock.calls[3][1]).toBe(again[2]);
    expect(names(db.saveChanges.mock.calls[3][2])).toEqual(['Push', 'Pull', 'Legs']);
  });

  it('that fails for good leaves the next change to write everything from what the database holds', async () => {
    const { update, whenSaved, storageStatus, readSaved, stored } = await opened();
    db.saveChanges.mockRejectedValue(new Error('QuotaExceededError'));
    update(startWorkout('Push'));
    await endOfTask();
    update(startWorkout('Pull'));
    await whenSaved();
    expect(storageStatus.get()).toBe('failed');
    expect(await readSaved()).toBeNull();

    db.saveChanges.mockClear().mockResolvedValue(undefined);
    update(startWorkout('Legs'));
    await whenSaved();
    expect(db.saveChanges).toHaveBeenCalledTimes(1);
    expect(db.saveChanges.mock.calls[0][1]).toBe(stored);
    expect(names(db.saveChanges.mock.calls[0][2])).toEqual(['Push', 'Pull', 'Legs']);
    expect(storageStatus.get()).toBe('ok');
  });

  it('is not started for a database that was let go of in the same breath', async () => {
    db.openDatabase.mockResolvedValue({ name: 'the database', close: vi.fn() });
    const { update, whenSaved, closeStore } = await opened();
    update(startWorkout('Push'));
    closeStore(); // before the end of the task, when the write would have been handed over
    await whenSaved();
    expect(db.saveChanges).not.toHaveBeenCalled();
  });
});
