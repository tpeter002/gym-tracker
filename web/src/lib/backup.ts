import { defaultSettings, EQUIPMENT, EXPORT_TARGETS, MUSCLE_GROUPS, normalizeSettings, restLength } from './types';
import type { AppState, BodyWeight, Exercise, ExerciseSuggestion, ExportState, SavedVideo, SetEntry, Settings, Workout, WorkoutEntry } from './types';
import { toDateInputValue } from './units';
import { ROUTINE_NAME_MAX } from './workouts';

// Everything lives in this browser's storage, so a file is the only way to
// keep a copy or to move to another browser or device.

const BACKUP_APP = 'gym-tracker-web';
const BACKUP_VERSION = 1;

/** Message is written for the person restoring the file. */
export class BackupError extends Error {}

export const backupFilename = (now = Date.now()) => `gym-tracker-backup-${toDateInputValue(now)}.json`;

export function exportBackup(state: AppState, now = Date.now()): string {
  // API keys stay out: a backup gets emailed, synced and left in download folders.
  // So does the inbox code, which belongs to this browser alone. And so do the
  // watch's readings and activities: they are a copy of what Garmin holds, and a
  // file that travels like that is no place for a year of somebody's sleep and heart rate.
  const { readings: _readings, activities: _activities, ...kept } = state;
  const data = { ...kept, settings: { ...state.settings, ...ownToThisBrowser(defaultSettings()) } };
  return JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now, data });
}

/** The settings that never leave the browser they were made in: not in a backup, not to an account. */
export const ownToThisBrowser = (settings: Settings) => ({
  apiKeys: settings.apiKeys,
  shareCode: settings.shareCode,
  garminKey: settings.garminKey,
  readingsFetchedAt: settings.readingsFetchedAt,
  readingsGapFrom: settings.readingsGapFrom,
  readingsVersion: settings.readingsVersion,
  lastBackupAt: settings.lastBackupAt,
  backupSnoozedUntil: settings.backupSnoozedUntil,
});

/**
 * What the app holds after restoring `backup` over `current`: everything from
 * the file, plus this browser's own API keys, inbox and the watch's readings
 * (which no file holds). The file is itself a
 * backup of what the app now holds, so the time it was made counts as this
 * browser's last backup (never a later one than now, whatever the file says).
 */
export function restoreBackup(current: AppState, backup: Backup, now = Date.now()): AppState {
  const own = ownToThisBrowser(current.settings);
  const lastBackupAt = Math.max(own.lastBackupAt, Math.min(backup.exportedAt ?? 0, now));
  return { ...backup.state, readings: current.readings, activities: current.activities, settings: { ...backup.state.settings, ...own, lastBackupAt } };
}

// --- the reminder -------------------------------------------------------------------
//
// Without an account the log exists in one browser only. Once enough has been
// logged since the last backup file, the Workout tab says so.

const DAY = 86_400_000;
/** This many workouts finished since the last backup are worth a reminder at once… */
export const BACKUP_AFTER_WORKOUTS = 5;
/** …and so is a single one that has gone this long without. */
export const BACKUP_AFTER_DAYS = 14;
/** How long "Remind Me Later" keeps the reminder away. */
export const BACKUP_SNOOZE_DAYS = 7;

export interface BackupReminder {
  /** Workouts finished since the last backup. */
  workouts: number;
  /** null when no backup was ever downloaded in this browser. */
  lastBackupAt: number | null;
}

/** What there is to remind of, if anything. A workout counts from the moment it was finished. */
export function backupReminder(state: AppState, now = Date.now()): BackupReminder | null {
  const { lastBackupAt, backupSnoozedUntil } = state.settings;
  if (now < backupSnoozedUntil) return null;
  const since = state.workouts.flatMap((workout) => (workout.endedAt !== null && workout.endedAt > lastBackupAt ? [workout.endedAt] : []));
  if (since.length === 0) return null;
  const waitedLongEnough = now - Math.min(...since) >= BACKUP_AFTER_DAYS * DAY;
  if (since.length < BACKUP_AFTER_WORKOUTS && !waitedLongEnough) return null;
  return { workouts: since.length, lastBackupAt: lastBackupAt > 0 ? lastBackupAt : null };
}

/** A backup was downloaded just now. */
export function noteBackup(state: AppState, now = Date.now()): void {
  state.settings.lastBackupAt = now;
  state.settings.backupSnoozedUntil = 0;
}

/** "Remind Me Later". */
export function snoozeBackupReminder(state: AppState, now = Date.now()): void {
  state.settings.backupSnoozedUntil = now + BACKUP_SNOOZE_DAYS * DAY;
}

export interface Backup {
  state: AppState;
  exportedAt: number | null;
}

type Raw = Record<string, unknown>;

const damaged = (what: string) => new BackupError(`The backup file is damaged (${what}).`);
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);

function object(value: unknown, what: string): Raw {
  if (!isObject(value)) throw damaged(what);
  return value;
}

function list<T>(value: unknown, what: string, read: (raw: Raw) => T): T[] {
  if (!Array.isArray(value)) throw damaged(what);
  return value.map((item) => read(object(item, what)));
}

function id(raw: Raw, what: string): string {
  if (typeof raw.id !== 'string' || !raw.id) throw damaged(what);
  return raw.id;
}

function time(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw damaged(what);
  return value;
}

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const strOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);
const numOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const oneOf = <T extends string>(values: readonly T[], value: unknown, fallback: T): T =>
  (values as readonly unknown[]).includes(value) ? (value as T) : fallback;

const readExercise = (raw: Raw): Exercise => {
  const exercise: Exercise = {
    id: id(raw, 'exercise'),
    name: str(raw.name),
    muscle: oneOf(MUSCLE_GROUPS, raw.muscle, 'other'),
    equipment: oneOf(EQUIPMENT, raw.equipment, 'other'),
    isCustom: raw.isCustom === true,
    notes: str(raw.notes),
    videoURL: strOrNull(raw.videoURL),
    videoId: strOrNull(raw.videoId),
    wantToTry: raw.wantToTry === true,
    createdAt: numOrNull(raw.createdAt) ?? 0,
  };
  const rest = restLength(raw.restSeconds);
  if (rest !== null) exercise.restSeconds = rest;
  return exercise;
};

const readSet = (raw: Raw): SetEntry => {
  const set: SetEntry = {
    id: id(raw, 'set'),
    weight: numOrNull(raw.weight),
    reps: numOrNull(raw.reps),
    rpe: numOrNull(raw.rpe),
    isWarmup: raw.isWarmup === true,
    isDone: raw.isDone === true,
  };
  const doneAt = numOrNull(raw.doneAt);
  if (doneAt !== null && set.isDone) set.doneAt = doneAt;
  return set;
};

const readEntry = (raw: Raw): WorkoutEntry => {
  const entry: WorkoutEntry = {
    id: id(raw, 'workout exercise'),
    exerciseId: strOrNull(raw.exerciseId),
    exerciseName: str(raw.exerciseName),
    notes: str(raw.notes),
    sets: list(raw.sets, 'sets', readSet),
  };
  if (raw.bothDumbbells === true) entry.bothDumbbells = true;
  return entry;
};

/** Where the workout stands with Strava and Garmin; absent when it was never queued or sent. */
function readExports(raw: unknown): Workout['exports'] {
  if (!isObject(raw)) return undefined;
  const found: NonNullable<Workout['exports']> = {};
  for (const target of EXPORT_TARGETS) {
    const item = raw[target];
    if (!isObject(item)) continue;
    const state: ExportState = { status: oneOf(['waiting', 'sent', 'failed'] as const, item.status, 'failed'), at: numOrNull(item.at) ?? 0 };
    if (typeof item.url === 'string' && /^https:\/\//.test(item.url)) state.url = item.url;
    if (typeof item.error === 'string' && item.error) state.error = item.error;
    found[target] = state;
  }
  return Object.keys(found).length > 0 ? found : undefined;
}

const readWorkout = (raw: Raw): Workout => {
  const workout: Workout = {
    id: id(raw, 'workout'),
    name: str(raw.name),
    startedAt: time(raw.startedAt, 'workout date'),
    endedAt: numOrNull(raw.endedAt),
    notes: str(raw.notes),
    entries: list(raw.entries, 'workout exercises', readEntry),
  };
  const exports = readExports(raw.exports);
  if (exports) workout.exports = exports;
  const routine = str(raw.routine).trim().slice(0, ROUTINE_NAME_MAX).trim();
  if (routine && workout.endedAt !== null) workout.routine = routine;
  return workout;
};

const readBodyWeight = (raw: Raw): BodyWeight => {
  const kg = numOrNull(raw.kg);
  if (kg === null || kg <= 0) throw damaged('body weight');
  return { id: id(raw, 'body weight'), date: time(raw.date, 'body weight date'), kg };
};

const readSuggestion = (raw: Raw): ExerciseSuggestion => ({
  name: str(raw.name),
  libraryMatch: strOrNull(raw.libraryMatch),
  muscleGroup: strOrNull(raw.muscleGroup),
  equipment: strOrNull(raw.equipment),
  notes: strOrNull(raw.notes),
  setsReps: strOrNull(raw.setsReps),
});

/** Only an embedded image, as from the analyzer: a remote address in a file would be fetched every time the video is shown. */
const embeddedImage = (value: unknown) => (typeof value === 'string' && value.startsWith('data:image/') ? value : null);

/** The first record under each id; a file that repeats one would otherwise have the later copy silently replace the earlier. */
function distinct<T extends { id: string }>(records: T[]): T[] {
  const seen = new Set<string>();
  return records.filter((record) => !seen.has(record.id) && seen.add(record.id));
}

const readVideo = (raw: Raw): SavedVideo => ({
  id: id(raw, 'video'),
  url: str(raw.url),
  title: str(raw.title),
  caption: str(raw.caption),
  thumbnail: embeddedImage(raw.thumbnail),
  addedAt: time(raw.addedAt, 'video date'),
  analyzedAt: numOrNull(raw.analyzedAt),
  analyzedBy: strOrNull(raw.analyzedBy),
  suggestions: list(raw.suggestions ?? [], 'video suggestions', readSuggestion),
});

/**
 * Reads one record of a kind from anything that isn't trusted to be well-formed
 * — a file, or what an account holds — checking it on the way in. Throws a
 * BackupError when it can't be one.
 */
export const RECORD_READERS = {
  exercises: readExercise,
  workouts: readWorkout,
  bodyWeights: readBodyWeight,
  videos: readVideo,
} as const;

/** Reads a file made by `exportBackup`, checking every record on the way in. */
export function parseBackup(text: string): Backup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!isObject(parsed) || parsed.app !== BACKUP_APP || typeof parsed.version !== 'number' || !isObject(parsed.data)) {
    throw new BackupError("That file isn't a Gym Tracker backup.");
  }
  if (parsed.version > BACKUP_VERSION) {
    throw new BackupError('That backup was made by a newer version of Gym Tracker.');
  }
  const data = parsed.data;
  const workouts = distinct(list(data.workouts, 'workouts', readWorkout));
  // Only one workout can be in progress; a file claiming more gets all but the newest closed.
  let seenActive = false;
  for (const workout of [...workouts].sort((a, b) => b.startedAt - a.startedAt)) {
    if (workout.endedAt !== null) continue;
    if (seenActive) workout.endedAt = workout.startedAt;
    seenActive = true;
  }
  return {
    exportedAt: numOrNull(parsed.exportedAt),
    state: {
      exercises: distinct(list(data.exercises, 'exercises', readExercise)),
      workouts,
      bodyWeights: distinct(list(data.bodyWeights, 'body weights', readBodyWeight)),
      videos: distinct(list(data.videos, 'videos', readVideo)),
      readings: [], // never taken from a file: restoring keeps the ones this browser has
      activities: [],
      // Keys, the inbox code and this browser's backup bookkeeping are never taken from a file, whatever it claims to hold.
      settings: { ...normalizeSettings(data.settings), ...ownToThisBrowser(defaultSettings()) },
      libraryVersion: numOrNull(data.libraryVersion) ?? 0,
    },
  };
}
