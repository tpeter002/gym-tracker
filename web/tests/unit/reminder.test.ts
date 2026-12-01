import { describe, expect, it } from 'vitest';
import {
  BACKUP_AFTER_DAYS, BACKUP_AFTER_WORKOUTS, BACKUP_SNOOZE_DAYS, backupReminder, exportBackup, noteBackup, parseBackup, restoreBackup,
  snoozeBackupReminder,
} from '../../src/lib/backup';
import { applyChanges, cloudView, readRemote, SETTINGS_KEY } from '../../src/lib/cloud/records';
import { seedLibrary } from '../../src/lib/exercises';
import { emptyState, normalizeSettings } from '../../src/lib/types';
import type { AppState } from '../../src/lib/types';
import { addExercise, finishWorkout, startEmpty } from '../../src/lib/workouts';

// The reminder to download a backup: when it speaks up, and what quiets it.

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 1, 18, 0).getTime();

/** A log with one finished workout for each of `endedDaysAgo`. */
function logged(...endedDaysAgo: number[]): AppState {
  const state = emptyState();
  seedLibrary(state);
  for (const days of endedDaysAgo) {
    const id = startEmpty(state, NOW - days * DAY - 3_600_000);
    addExercise(state, id, state.exercises[0].id);
    Object.assign(state.workouts.at(-1)!.entries[0].sets[0], { weight: 50, reps: 5, isDone: true });
    finishWorkout(state, id, NOW - days * DAY);
  }
  return state;
}

describe('the backup reminder', () => {
  it('has nothing to say about an empty log, or one with only a workout in progress', () => {
    expect(backupReminder(emptyState(), NOW)).toBeNull();
    const state = emptyState();
    startEmpty(state, NOW - 30 * DAY);
    expect(backupReminder(state, NOW)).toBeNull();
  });

  it('waits until enough workouts have been logged', () => {
    expect(BACKUP_AFTER_WORKOUTS).toBe(5);
    expect(backupReminder(logged(4, 3, 2, 1), NOW)).toBeNull();
    expect(backupReminder(logged(4, 3, 2, 1, 0), NOW)).toEqual({ workouts: 5, lastBackupAt: null });
  });

  it('speaks up for a single workout once that has gone two weeks without a backup', () => {
    expect(BACKUP_AFTER_DAYS).toBe(14);
    expect(backupReminder(logged(13.9), NOW)).toBeNull();
    expect(backupReminder(logged(14), NOW)).toEqual({ workouts: 1, lastBackupAt: null });
    expect(backupReminder(logged(400, 2), NOW)).toEqual({ workouts: 2, lastBackupAt: null }); // an imported history counts
  });

  it('counts only what was finished since the last backup', () => {
    const state = logged(40, 30, 20, 3, 2, 1);
    noteBackup(state, NOW - 10 * DAY);
    expect(state.settings.lastBackupAt).toBe(NOW - 10 * DAY);
    expect(backupReminder(state, NOW)).toBeNull(); // three since, the oldest three days ago
    expect(backupReminder(state, NOW + 11 * DAY)).toEqual({ workouts: 3, lastBackupAt: NOW - 10 * DAY });

    noteBackup(state, NOW + 11 * DAY);
    expect(backupReminder(state, NOW + 400 * DAY)).toBeNull(); // nothing new, however long ago
  });

  it('keeps quiet for a week after "Remind Me Later", and a download ends the wait', () => {
    expect(BACKUP_SNOOZE_DAYS).toBe(7);
    const state = logged(20);
    snoozeBackupReminder(state, NOW);
    expect(backupReminder(state, NOW)).toBeNull();
    expect(backupReminder(state, NOW + 7 * DAY - 1)).toBeNull();
    expect(backupReminder(state, NOW + 7 * DAY)).toEqual({ workouts: 1, lastBackupAt: null });

    snoozeBackupReminder(state, NOW);
    noteBackup(state, NOW);
    expect(state.settings.backupSnoozedUntil).toBe(0);
  });
});

describe('its bookkeeping', () => {
  it('belongs to one browser: a backup file neither carries it nor brings it', () => {
    const state = logged(1);
    noteBackup(state, NOW);
    snoozeBackupReminder(state, NOW);
    const file = JSON.parse(exportBackup(state, NOW)) as { data: { settings: Record<string, unknown> } };
    expect(file.data.settings).toMatchObject({ lastBackupAt: 0, backupSnoozedUntil: 0 });

    file.data.settings.lastBackupAt = NOW + 999 * DAY;
    file.data.settings.backupSnoozedUntil = NOW + 999 * DAY;
    expect(parseBackup(JSON.stringify(file)).state.settings).toMatchObject({ lastBackupAt: 0, backupSnoozedUntil: 0 });
  });

  it('takes a restored file for this browser\'s backup, as of when the file was made', () => {
    const elsewhere = logged(9, 8, 7, 6, 5, 4);
    const backup = parseBackup(exportBackup(elsewhere, NOW - 3 * DAY));
    const restored = restoreBackup(emptyState(), backup, NOW);
    expect(restored.settings.lastBackupAt).toBe(NOW - 3 * DAY);
    expect(backupReminder(restored, NOW)).toBeNull(); // everything in it is in the file

    // A later backup made here still counts; a file from the future does not move the clock forward.
    const here = emptyState();
    noteBackup(here, NOW - DAY);
    expect(restoreBackup(here, backup, NOW).settings.lastBackupAt).toBe(NOW - DAY);
    const ahead = parseBackup(exportBackup(elsewhere, NOW + 50 * DAY));
    expect(restoreBackup(emptyState(), ahead, NOW).settings.lastBackupAt).toBe(NOW);
    expect(restoreBackup(emptyState(), { ...backup, exportedAt: null }, NOW).settings.lastBackupAt).toBe(0);
  });

  it('is not sent to an account, nor taken from one', () => {
    const state = logged(1);
    noteBackup(state, NOW);
    snoozeBackupReminder(state, NOW);
    const fields = Object.keys(JSON.parse(cloudView(state).get(SETTINGS_KEY)!));
    expect(fields).not.toContain('lastBackupAt');
    expect(fields).not.toContain('backupSnoozedUntil');

    const change = readRemote({
      key: SETTINGS_KEY, kind: 'settings', payload: JSON.stringify({ unit: 'lb', lastBackupAt: 5, backupSnoozedUntil: 6 }), deleted: false, format: 1, at: 1,
    })!;
    applyChanges(state, [change]);
    expect(state.settings).toMatchObject({ unit: 'lb', lastBackupAt: NOW, backupSnoozedUntil: NOW + 7 * DAY });
  });

  it('reads anything but a time as "never"', () => {
    for (const stored of [undefined, null, 'yesterday', -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(normalizeSettings({ lastBackupAt: stored, backupSnoozedUntil: stored })).toMatchObject({ lastBackupAt: 0, backupSnoozedUntil: 0 });
    }
    expect(normalizeSettings({ lastBackupAt: NOW, backupSnoozedUntil: NOW + DAY })).toMatchObject({ lastBackupAt: NOW, backupSnoozedUntil: NOW + DAY });
  });
});
