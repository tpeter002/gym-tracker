// The analyzer (server/analyzer.py) answers with these same muscle and equipment values.
export const MUSCLE_GROUPS = [
  'chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'core',
  'quads', 'hamstrings', 'glutes', 'calves', 'fullBody', 'cardio', 'other',
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const EQUIPMENT = [
  'barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'other',
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function muscleTitle(muscle: MuscleGroup): string {
  if (muscle === 'fullBody') return 'Full Body';
  if (muscle === 'glutes') return 'Glutes & Hips';
  return capitalize(muscle);
}

export function equipmentTitle(equipment: Equipment): string {
  return capitalize(equipment);
}

/** Leg day, push day, pull day: the part of the body a muscle belongs to, for the muscles that belong to one. */
export const BODY_REGIONS = ['push', 'pull', 'legs'] as const;
export type BodyRegion = (typeof BODY_REGIONS)[number];
export const BODY_REGION_TITLES: Record<BodyRegion, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
export const REGION_OF: Partial<Record<MuscleGroup, BodyRegion>> = {
  quads: 'legs', hamstrings: 'legs', glutes: 'legs', calves: 'legs',
  chest: 'push', shoulders: 'push', triceps: 'push',
  back: 'pull', biceps: 'pull', forearms: 'pull',
};

export type WeightUnit = 'kg' | 'lb';
export type EffortScale = 'rpe' | 'rir';
/** Whose strength standards the ranks are measured against. */
export type RankStandards = 'men' | 'women';

/** Services whose models can name the exercises in a video; the analyzer knows the same ids. */
export const MODEL_PROVIDERS = ['anthropic', 'zai', 'openrouter', 'gemini'] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export const MODEL_PROVIDER_TITLES: Record<ModelProvider, string> = {
  anthropic: 'Claude (Anthropic)',
  zai: 'Z.ai (GLM)',
  openrouter: 'OpenRouter',
  gemini: 'Gemini (Google)',
};

/** Services a finished workout can be sent to; the analyzer knows the same ids. */
export const EXPORT_TARGETS = ['strava', 'garmin'] as const;
export type ExportTarget = (typeof EXPORT_TARGETS)[number];

export const EXPORT_TARGET_TITLES: Record<ExportTarget, string> = { strava: 'Strava', garmin: 'Garmin Connect' };

/** Where a workout stands with one of those services. */
export interface ExportState {
  /** waiting: goes out when the analyzer can be reached. failed: needs a look before it is tried again. */
  status: 'waiting' | 'sent' | 'failed';
  /** When it was queued, sent or refused. */
  at: number;
  /** The activity's page on the service, once sent. */
  url?: string;
  /** Why it failed or is still waiting, in the analyzer's words. */
  error?: string;
}

// All times are milliseconds since the epoch.

export interface Exercise {
  id: string;
  name: string;
  muscle: MuscleGroup;
  equipment: Equipment;
  isCustom: boolean;
  notes: string;
  /** Link to the clip this exercise came from, if any. */
  videoURL: string | null;
  /** The saved video it was added from; null once that video is deleted. */
  videoId: string | null;
  /** On the to-try list — put there by a saved video or by hand — until it is done in a workout. */
  wantToTry: boolean;
  createdAt: number;
  /**
   * How long the rest after a set of this exercise is, in seconds; 0 for none.
   * Absent means as long as Settings say, which is what most exercises do.
   */
  restSeconds?: number;
}

export interface SetEntry {
  id: string;
  /** Kilograms; null for bodyweight. */
  weight: number | null;
  reps: number | null;
  /** Effort is stored as RPE whichever scale is shown. */
  rpe: number | null;
  isWarmup: boolean;
  isDone: boolean;
  /**
   * When it was ticked off, while the workout was running. Absent for sets
   * that were imported, typed in afterwards, or logged before this was kept.
   */
  doneAt?: number;
}

/** One exercise performed inside one workout. */
export interface WorkoutEntry {
  id: string;
  /** null once the exercise has been deleted. */
  exerciseId: string | null;
  /** Kept so history stays readable if the exercise is later deleted. */
  exerciseName: string;
  notes: string;
  sets: SetEntry[];
  /**
   * Dumbbell exercises only: the weights were typed in for the two dumbbells
   * together. Absent means one dumbbell, which is how Strong logs them and how
   * the ranks' standards count.
   */
  bothDumbbells?: boolean;
}

export interface Workout {
  id: string;
  name: string;
  startedAt: number;
  /** null while the workout is in progress. */
  endedAt: number | null;
  notes: string;
  entries: WorkoutEntry[];
  /** Per service, once the workout has been queued for it or sent by hand. */
  exports?: Partial<Record<ExportTarget, ExportState>>;
  /** The name this finished workout is kept under as a routine: a pattern to start new workouts from. */
  routine?: string;
}

export interface BodyWeight {
  id: string;
  date: number;
  kg: number;
}

/**
 * One day as a Garmin watch measured it. Garmin files a night under the day it
 * ended on, so a day's sleep and HRV are those of the night before it.
 */
export interface Reading {
  /** The calendar day, "2026-12-01" — which is what tells one reading from another. */
  id: string;
  /** Heart-rate variability averaged over the night (RMSSD), in milliseconds. */
  hrv: number | null;
  /** Garmin's own word on where that stands ("balanced", "unbalanced", "low"…). */
  hrvStatus: string | null;
  sleepSeconds: number | null;
  /** When the night began and ended, in minutes from the day's midnight: −50 is ten past eleven the evening before. */
  sleepStart: number | null;
  sleepEnd: number | null;
  /** Garmin's sleep score, out of 100. */
  sleepScore: number | null;
  /** Beats a minute. */
  restingHR: number | null;
  /** Garmin's stress level averaged over the day, out of 100. */
  stress: number | null;
  /** Body Battery at its fullest and emptiest that day, out of 100. */
  batteryHigh: number | null;
  batteryLow: number | null;
  /** Steps counted that day; a day the watch lay in a drawer has few or none. */
  steps: number | null;
}

export const ACTIVITY_KINDS = ['run', 'ride', 'swim', 'walk', 'row', 'other'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** A run, a ride, a swim or the like as the watch recorded it. Lifting is not among them: that is what the log is for. */
export interface Activity {
  /** Garmin's own number for it. */
  id: string;
  /** The calendar day it began on, where it was: "2026-12-01". */
  day: string;
  startedAt: number;
  kind: ActivityKind;
  /** On a treadmill, a trainer or in a pool. */
  indoor: boolean;
  seconds: number;
  meters: number | null;
  /** Beats a minute. */
  averageHR: number | null;
  /** Garmin's count of minutes at moderate and at vigorous effort. */
  moderateMinutes: number | null;
  vigorousMinutes: number | null;
}

/** One exercise the analyzer found in a video. */
export interface ExerciseSuggestion {
  name: string;
  /** Exact name of a library exercise when the analyzer recognised one. */
  libraryMatch: string | null;
  muscleGroup: string | null;
  equipment: string | null;
  /** Short how-to, in the analyzer's words. */
  notes: string | null;
  /** Sets × reps when the video prescribes them. */
  setsReps: string | null;
}

/** What the analyzer says about a video. */
export interface AnalysisResult {
  title: string | null;
  caption: string | null;
  thumbnail: string | null;
  exercises: ExerciseSuggestion[];
  /** The model that answered, when the analyzer says (older analyzers don't). */
  model?: string | null;
}

/** A workout clip saved from Instagram, TikTok, YouTube… */
export interface SavedVideo {
  id: string;
  url: string;
  title: string;
  caption: string;
  /** A small image as a data: URL, from the analyzer. */
  thumbnail: string | null;
  addedAt: number;
  analyzedAt: number | null;
  /** The model that named the exercises. Absent on videos analyzed before this was recorded. */
  analyzedBy?: string | null;
  /** Kept so reopening the video doesn't cost another AI call. */
  suggestions: ExerciseSuggestion[];
}

export interface Settings {
  unit: WeightUnit;
  effort: EffortScale;
  /** Empty means the analyzer is the server this page came from. */
  analyzerURL: string;
  /** Which service names the exercises in a video. Empty leaves the choice to the analyzer. */
  modelProvider: ModelProvider | '';
  /** The model to ask at each service. Empty means that service's default. */
  models: Record<ModelProvider, string>;
  /** Your own API key for each service. Kept in this browser only — a backup never contains them. */
  apiKeys: Record<ModelProvider, string>;
  /** What a working set without an effort typed in is taken to have been, in RPE (see effort.ts). */
  assumedRpe: number;
  /** Whether a workout is sent to each connected service as soon as it is finished. */
  autoExport: Record<ExportTarget, boolean>;
  /** How long the rest between sets is, in seconds; 0 switches the timer off. An exercise may have a length of its own. */
  restSeconds: number;
  /** The same after a lift that uses many joints (isCompound in exercises.ts). */
  compoundRestSeconds: number;
  /** Whether the end of a rest is marked with a sound. */
  restSound: boolean;
  /** Which strength standards lifts are ranked against. Empty until chosen; nothing is ranked before that. */
  rankStandards: RankStandards | '';
  /**
   * Names this browser's inbox at the analyzer, where links shared from other
   * apps wait (see inbox.ts). Made on first use; a backup never contains it,
   * or two devices would empty each other's inbox.
   */
  shareCode: string;
  /**
   * A Garmin Personal API key, for fetching what the watch measured (see
   * readings.ts). Kept in this browser only, like the keys above.
   */
  garminKey: string;
  /** When the readings were last fetched in this browser; 0 when never. Stays here too. */
  readingsFetchedAt: number;
  /** The first day of a fetch that came back incomplete, to be asked for again; empty when nothing is missing. Stays here too. */
  readingsGapFrom: string;
  /** Which READINGS_VERSION the readings were fetched for; behind it, everything recent is asked for once more. Stays here too. */
  readingsVersion: number;
  /** When a backup was last downloaded in this browser, or restored into it; 0 when never. Like the code above, it stays here. */
  lastBackupAt: number;
  /** The reminder to download one keeps quiet until then (see backup.ts). Stays in this browser too. */
  backupSnoozedUntil: number;
}

export interface AppState {
  exercises: Exercise[];
  workouts: Workout[];
  bodyWeights: BodyWeight[];
  videos: SavedVideo[];
  /**
   * What the watch measured, a record a day. A copy of what Garmin holds, kept
   * in this browser only: it is in no backup and goes to no account.
   */
  readings: Reading[];
  /** The runs, rides and swims it recorded. The same goes for them. */
  activities: Activity[];
  settings: Settings;
  /** Version of the built-in exercise list that has been added so far. */
  libraryVersion: number;
}

/** Until something else is chosen: a rep or two left, which is how most sets of ordinary training end. */
export const ASSUMED_RPE = 8.5;

/** An effort in RPE, from storage or a file; null for anything that isn't one on the half-step scale of 5 to 10. */
export const effortRating = (value: unknown): number | null =>
  (typeof value === 'number' && value >= 5 && value <= 10 ? Math.round(value * 2) / 2 : null);

const perProvider = (read: (provider: ModelProvider) => string) =>
  Object.fromEntries(MODEL_PROVIDERS.map((provider) => [provider, read(provider)])) as Record<ModelProvider, string>;

export const defaultSettings = (): Settings => ({
  unit: 'kg',
  effort: 'rpe',
  analyzerURL: '',
  modelProvider: '',
  models: perProvider(() => ''),
  apiKeys: perProvider(() => ''),
  assumedRpe: ASSUMED_RPE,
  autoExport: { strava: false, garmin: false },
  restSeconds: 180,
  compoundRestSeconds: 300,
  restSound: true,
  rankStandards: '',
  shareCode: '',
  garminKey: '',
  readingsFetchedAt: 0,
  readingsGapFrom: '',
  readingsVersion: 0,
  lastBackupAt: 0,
  backupSnoozedUntil: 0,
});

/** A rest's length as whole seconds, from storage or a file; null for anything that isn't one (an hour is the most). */
export function restLength(value: unknown): number | null {
  return typeof value === 'number' && value >= 0 && value <= 3600 ? Math.round(value) : null;
}

/** The one length there was before compound lifts had their own, unless something else was chosen. */
const OLD_REST_SECONDS = 120;

/**
 * The two rest lengths. Settings from before compound lifts had a length of
 * their own move to today's defaults if they stood at the old one; a length
 * someone chose goes on counting for every lift.
 */
function restLengths(stored: Record<string, unknown>): Pick<Settings, 'restSeconds' | 'compoundRestSeconds'> {
  const { restSeconds, compoundRestSeconds } = defaultSettings();
  const [rest, compound] = [restLength(stored.restSeconds), restLength(stored.compoundRestSeconds)];
  if (compound) return { restSeconds: rest ?? restSeconds, compoundRestSeconds: compound };
  if (rest === null || rest === OLD_REST_SECONDS) return { restSeconds, compoundRestSeconds };
  return { restSeconds: rest, compoundRestSeconds: rest || compoundRestSeconds };
}

/** What the analyzer accepts as an inbox code. */
export const SHARE_CODE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Settings as they come out of storage or a backup file, made whole: anything
 * missing or of the wrong kind gets its default. Settings saved before a field
 * existed simply lack it.
 */
export function normalizeSettings(raw: unknown): Settings {
  const stored = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const moment = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
  const flags = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const table = (value: unknown) => {
    const entries = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    return perProvider((provider) => text(entries[provider]));
  };
  return {
    unit: stored.unit === 'lb' ? 'lb' : 'kg',
    effort: stored.effort === 'rir' ? 'rir' : 'rpe',
    analyzerURL: text(stored.analyzerURL),
    modelProvider: (MODEL_PROVIDERS as readonly unknown[]).includes(stored.modelProvider) ? (stored.modelProvider as ModelProvider) : '',
    models: table(stored.models),
    apiKeys: table(stored.apiKeys),
    assumedRpe: effortRating(stored.assumedRpe) ?? ASSUMED_RPE,
    autoExport: { strava: flags(stored.autoExport).strava === true, garmin: flags(stored.autoExport).garmin === true },
    // Settings from before the timer existed get it switched on, like a new browser.
    ...restLengths(stored),
    restSound: stored.restSound !== false,
    rankStandards: stored.rankStandards === 'men' || stored.rankStandards === 'women' ? stored.rankStandards : '',
    shareCode: SHARE_CODE.test(text(stored.shareCode)) ? text(stored.shareCode) : '',
    garminKey: text(stored.garminKey),
    readingsFetchedAt: moment(stored.readingsFetchedAt),
    readingsGapFrom: text(stored.readingsGapFrom),
    readingsVersion: moment(stored.readingsVersion),
    lastBackupAt: moment(stored.lastBackupAt),
    backupSnoozedUntil: moment(stored.backupSnoozedUntil),
  };
}

export function emptyState(): AppState {
  return {
    exercises: [],
    workouts: [],
    bodyWeights: [],
    videos: [],
    readings: [],
    activities: [],
    settings: defaultSettings(),
    libraryVersion: 0,
  };
}
