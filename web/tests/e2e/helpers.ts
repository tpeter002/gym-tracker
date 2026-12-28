import { expect } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { exportBackup } from '../../src/lib/backup';
import { seedLibrary } from '../../src/lib/exercises';
import { uid } from '../../src/lib/ids';
import { emptyState } from '../../src/lib/types';
import type { AppState, Workout } from '../../src/lib/types';
import { linkExercise } from '../../src/lib/videos';

const DAY = 86_400_000;

function noonDaysAgo(now: number, days: number): number {
  const date = new Date(now);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return date.getTime();
}

/**
 * Four weeks of push / pull / legs, body-weight entries, and one saved video
 * with two exercises waiting on the to-try list — as a backup file's text.
 */
export function demoBackup(now = Date.now()): string {
  const state: AppState = emptyState();
  seedLibrary(state);
  const exercise = (name: string) => state.exercises.find((candidate) => candidate.name === name)!;

  const plans: { name: string; lifts: [string, number | null, number, number][] }[] = [
    { name: 'Push', lifts: [['Bench Press (Barbell)', 80, 8, 3], ['Overhead Press (Dumbbell)', 24, 10, 3], ['Triceps Rope Pushdown (Cable)', 27.5, 12, 3]] },
    { name: 'Pull', lifts: [['Pull Up', null, 9, 3], ['Bent Over Row (Barbell)', 70, 8, 3], ['Bicep Curl (Dumbbell)', 14, 12, 3]] },
    { name: 'Legs', lifts: [['Squat (Barbell)', 100, 6, 3], ['Romanian Deadlift (Barbell)', 90, 8, 3], ['Leg Extension (Machine)', 55, 12, 2]] },
  ];
  for (let week = 0; week < 4; week++) {
    plans.forEach((plan, index) => {
      // Whole calendar days back, at noon, so "4 days ago" is true whatever the time of day the tests run at.
      // The latest one (Legs, today) ended an hour ago, so a workout logged in a test is the newest.
      const daysBack = (3 - week) * 7 + (4 - index * 2);
      const start = daysBack === 0 ? now - 122 * 60_000 : noonDaysAgo(now, daysBack);
      const workout: Workout = {
        id: uid(), name: plan.name, startedAt: start, endedAt: start + 62 * 60_000, notes: '',
        entries: plan.lifts.map(([name, weight, reps, sets]) => ({
          id: uid(), exerciseId: exercise(name).id, exerciseName: name, notes: '',
          sets: Array.from({ length: sets }, (_, setIndex) => ({
            id: uid(),
            weight: weight === null ? null : weight + week * 2.5,
            reps: reps - setIndex,
            rpe: 7.5 + setIndex * 0.5,
            isWarmup: false,
            isDone: true,
          })),
        })),
      };
      state.workouts.push(workout);
    });
  }

  for (let day = 56; day >= 0; day -= 4) {
    state.bodyWeights.push({ id: uid(), date: now - day * DAY, kg: 84.2 - (56 - day) * 0.03 + (day % 8 === 0 ? 0.4 : -0.1) });
  }

  const video = {
    id: uid(), url: 'https://www.youtube.com/shorts/demo', title: '3 cable moves for bigger rear delts', caption: '',
    thumbnail: null, addedAt: now, analyzedAt: now, suggestions: [],
  };
  state.videos.push(video);
  for (const name of ['Face Pull (Cable)', 'Reverse Fly (Cable)']) linkExercise(exercise(name), video);

  return exportBackup(state, now);
}

/** Loads the demo data the way a person would: Settings → Restore Backup. */
export async function seed(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await page.getByLabel('Backup file').setInputFiles({
    name: 'gym-tracker-backup.json', mimeType: 'application/json', buffer: Buffer.from(demoBackup()),
  });
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('Restored 12 workouts from the backup.')).toBeVisible();
}

/** Opens the picker from the running workout and adds one exercise through search. */
export async function addExercise(page: Page, search: string, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Add Exercise' }).click();
  const picker = page.getByRole('dialog', { name: 'Add Exercise' });
  await picker.getByRole('searchbox').fill(search);
  await picker.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) }).click();
  await picker.getByRole('button', { name: 'Add 1 Exercise' }).click();
  await expect(picker).toBeHidden();
}

/** `text` as a regular expression that matches exactly that text. */
export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Stands in for the analyzer: /health says yes, /analyze answers with `body`. */
export async function mockAnalyzer(page: Page, status: number, body: unknown): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/health', (route) => route.fulfill({ json: { ok: true } }));
  await page.route('**/analyze', (route) => {
    requests.push(route.request().postData() ?? '');
    return route.fulfill({ status, json: body });
  });
  return requests;
}

/** What a current analyzer says about its model services in /health. */
export const ANALYZER_SERVICES = {
  ok: true,
  default_provider: 'anthropic',
  providers: [
    { id: 'anthropic', label: 'Anthropic', default_model: 'claude-opus-5-5', has_key: true },
    { id: 'zai', label: 'Z.ai', default_model: 'glm-4.6v-flash', has_key: false },
    { id: 'openrouter', label: 'OpenRouter', default_model: 'openrouter/free', has_key: false },
    { id: 'gemini', label: 'Google', default_model: 'gemini-3.8-flash', has_key: false },
  ],
};

/**
 * Stands in for an analyzer that lets the app choose the model: /health lists
 * the services, /models suggests names, and /analyze answers with CANNED_ANALYSIS
 * plus the model it was asked for. Returns the /analyze requests as they arrive.
 */
export async function mockModelAnalyzer(page: Page): Promise<Record<string, unknown>[]> {
  const requests: Record<string, unknown>[] = [];
  await page.route('**/health', (route) => route.fulfill({ json: ANALYZER_SERVICES }));
  await page.route(/\/models\?provider=/, (route) => {
    const provider = new URL(route.request().url()).searchParams.get('provider');
    const models = provider === 'zai'
      ? [{ id: 'glm-4.6v-flash', label: 'GLM-4.6V Flash — free' }, { id: 'glm-5.3-flash', label: 'GLM-5.3 Flash' }]
      : [{ id: 'openrouter/free', label: 'Free Models Router — free' }];
    return route.fulfill({ json: { provider, default_model: models[0].id, models } });
  });
  await page.route('**/analyze', (route) => {
    const sent = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
    requests.push(sent);
    const provider = sent.provider ?? 'anthropic';
    const fallback = ANALYZER_SERVICES.providers.find((service) => service.id === provider)?.default_model;
    return route.fulfill({ json: { ...CANNED_ANALYSIS, provider, model: sent.model ?? fallback } });
  });
  return requests;
}

/** Saves a link under Saved Videos and lands on that video's page. */
export async function saveVideo(page: Page, link: string): Promise<void> {
  await page.goto('/#/videos');
  await page.getByRole('button', { name: 'Add Link', exact: true }).click();
  await page.getByRole('textbox', { name: 'Video link' }).fill(link);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Saved Video' })).toBeVisible();
}

export const CANNED_ANALYSIS = {
  title: '3 cable moves for rear delts',
  caption: 'Save this for your next pull day',
  exercises: [
    {
      name: 'Cable Face Pull', library_match: 'Face Pull (Cable)', muscle_group: 'shoulders', equipment: 'cable',
      notes: 'Rope at eye level, pull to the forehead, elbows high.', sets_reps: '3 x 15',
    },
    {
      name: 'Half-Kneeling Cable Y Raise', library_match: null, muscle_group: 'shoulders', equipment: 'cable',
      notes: 'One knee down, raise the arm up and out in a Y.', sets_reps: null,
    },
  ],
};

interface ServiceState {
  configured: boolean;
  connected: boolean;
  account: string | null;
}

/** The analyzer's side of Strava and Garmin, as the browser tests steer it. */
export interface ConnectorMock {
  /** False: every request to the analyzer fails, as when the Mac is out of reach. */
  online: boolean;
  services: { strava: ServiceState; garmin: ServiceState };
  /** What /exports/<target> answers; the default accepts the workout. */
  answers: Record<string, { status: number; json: unknown }>;
  /** Garmin wants a verification code before it lets anyone in. */
  garminNeedsCode: boolean;
  /** The service of every request to send a workout, answered or not. */
  attempts: string[];
  /** Every workout that was posted, in order. */
  exports: { target: string; body: { unit: string; effort: string; workout: { id: string; name: string; exercises: { name: string; sets: unknown[] }[] } } }[];
  /** Every body posted to /garmin/connect. */
  garminLogins: Record<string, unknown>[];
}

const ACCOUNT = 'Sam Lifter';

/** Stands in for the analyzer's connections: /connections, /exports/…, /garmin/connect and the two disconnects. */
export async function mockConnections(page: Page, connected: { strava?: boolean; garmin?: boolean; stravaConfigured?: boolean } = {}): Promise<ConnectorMock> {
  const mock: ConnectorMock = {
    online: true,
    services: {
      strava: { configured: connected.stravaConfigured ?? true, connected: connected.strava ?? false, account: connected.strava ? ACCOUNT : null },
      garmin: { configured: true, connected: connected.garmin ?? false, account: connected.garmin ? ACCOUNT : null },
    },
    answers: {},
    garminNeedsCode: false,
    attempts: [],
    exports: [],
    garminLogins: [],
  };
  const answer = (route: Route, status: number, json: unknown, headers: Record<string, string> = {}) =>
    (mock.online ? route.fulfill({ status, json, headers }) : route.abort());

  await page.route('**/health', (route) => answer(route, 200, { ok: true }));
  await page.route('**/connections', (route) => answer(route, 200, mock.services));
  await page.route(/\/exports\/(strava|garmin)$/, (route) => {
    const target = route.request().url().split('/').pop()!;
    mock.attempts.push(target);
    if (!mock.online) return route.abort();
    mock.exports.push({ target, body: JSON.parse(route.request().postData() ?? '{}') });
    const number = mock.exports.length;
    const fallback = { status: 200, json: { id: String(number), url: `https://example.org/${target}/activity/${number}`, already: false } };
    const chosen = mock.answers[target] ?? fallback;
    return route.fulfill({ status: chosen.status, json: chosen.json });
  });
  await page.route(/\/(strava|garmin)\/disconnect$/, (route) => {
    const target = route.request().url().includes('/strava/') ? 'strava' : 'garmin';
    mock.services[target] = { ...mock.services[target], connected: false, account: null };
    return answer(route, 200, mock.services);
  });
  await page.route('**/garmin/connect', (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, string>;
    mock.garminLogins.push(body);
    if (body.mfa_code) {
      if (body.mfa_code !== '123456') return answer(route, 401, { detail: "Garmin didn't accept the login (Wrong code)." });
    } else if (body.password !== 'correct-horse') {
      return answer(route, 401, { detail: "Garmin didn't accept the login (Invalid credentials)." });
    } else if (mock.garminNeedsCode) {
      return answer(route, 409, { detail: 'Garmin sent a verification code to your email or phone; enter it to finish.' }, { 'X-Needs-Code': '1' });
    }
    mock.services.garmin = { configured: true, connected: true, account: ACCOUNT };
    return answer(route, 200, mock.services);
  });
  return mock;
}

/** Logs one set of bench press in a new workout and finishes it; ends on the History page. */
export async function logAndFinishWorkout(page: Page): Promise<void> {
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Start Empty Workout' }).click();
  await addExercise(page, 'bench press', 'Bench Press (Barbell)');
  const bench = page.getByRole('region', { name: 'Bench Press (Barbell)' });
  await bench.getByLabel('Weight').first().fill('80');
  await bench.getByLabel('Reps').first().fill('8');
  await bench.getByRole('button', { name: 'Mark set as done' }).first().click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('alertdialog', { name: 'Finish workout?' }).getByRole('button', { name: 'Finish' }).click();
  await expect(page).toHaveURL(/#\/history$/);
}

/** The analyzer's inbox for links shared from other apps, as the browser tests steer it. */
export interface InboxMock {
  /** What waits for the app. Add to it to share another link. */
  links: { id: string; url: string; added_at: number }[];
  /** Inbox addresses the app asked for, in order. */
  asked: string[];
  /** Ids the app reported as taken, one list per report. */
  taken: string[][];
}

/** Stands in for /inbox/<code> and /inbox/<code>/taken. Taken links stop waiting, as at the real analyzer. */
export async function mockInbox(page: Page, urls: string[] = []): Promise<InboxMock> {
  const mock: InboxMock = { links: [], asked: [], taken: [] };
  let shared = 0;
  const share = (url: string) => mock.links.push({ id: `link-${++shared}`, url, added_at: Date.now() });
  urls.forEach(share);
  await page.route(/\/inbox\/[\w-]+$/, (route) => {
    mock.asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { links: mock.links } });
  });
  await page.route(/\/inbox\/[\w-]+\/taken$/, (route) => {
    const { ids } = JSON.parse(route.request().postData() ?? '{}') as { ids: string[] };
    mock.taken.push(ids);
    mock.links = mock.links.filter((link) => !ids.includes(link.id));
    return route.fulfill({ json: { links: mock.links } });
  });
  return mock;
}

/** The analyzer's side of the watch's readings, as the browser tests steer it. */
export interface ReadingsMock {
  /** What /garmin/readings answers. */
  answer: { status: number; json: unknown };
  /** Whether the analyzer says it has a Garmin key of its own. */
  ownKey: boolean;
  /** Every body posted to /garmin/readings. */
  requests: { start: string; end: string; api_key?: string }[];
}

/**
 * Six weeks of made-up days ending today, as the analyzer sends them: five
 * ordinary weeks, then a rough one — HRV down all week, the pulse up for three
 * days, the last two nights short.
 */
export function roughWeek(now = Date.now()): Record<string, unknown>[] {
  const today = new Date(now);
  return Array.from({ length: 42 }, (_, index) => {
    const ago = 41 - index;
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago, 12);
    const pad = (value: number) => String(value).padStart(2, '0');
    return {
      date: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
      hrv: ago < 7 ? 44 : ago % 2 ? 58 : 66,
      hrv_status: ago < 7 ? 'low' : 'balanced',
      sleep_seconds: ago < 2 ? 5 * 3600 + 600 : 7.5 * 3600,
      sleep_score: ago < 2 ? 52 : 81,
      sleep_start: ago % 2 ? -50 : -20, // ten past eleven, twenty to twelve
      sleep_end: 400,
      resting_hr: ago < 3 ? 58 : 49 + (ago % 3),
      stress: ago < 7 ? 46 : 28,
      battery_high: ago < 7 ? 61 : 92,
      battery_low: 18,
      steps: ago % 7 === 0 ? 3000 : 4600,
    };
  });
}

/** A month of made-up activities, as the analyzer sends them: a treadmill run every fourth day, one swim, and lifting the watch recorded too. */
export function someCardio(now = Date.now()): Record<string, unknown>[] {
  const at = (daysAgo: number, id: string, type: string, values: Record<string, unknown>) => {
    const start = noonDaysAgo(now, daysAgo) - 4 * 3_600_000; // eight in the morning
    const day = new Date(start);
    const pad = (value: number) => String(value).padStart(2, '0');
    return {
      id, type, date: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`, started_at: start,
      seconds: 1800, meters: 5000, average_hr: 142, moderate_minutes: 10, vigorous_minutes: 20, ...values,
    };
  };
  return [
    ...[25, 21, 17, 13, 9, 5, 1].map((daysAgo) => at(daysAgo, `run-${daysAgo}`, 'treadmill_running', {})),
    at(3, 'swim', 'lap_swimming', { meters: 1500, average_hr: null, moderate_minutes: null, vigorous_minutes: null }),
    at(2, 'lifting', 'strength_training', { meters: null }),
  ];
}

/** Stands in for /garmin/readings, and for the /health that says whether the analyzer has a key. */
export async function mockReadings(page: Page, days: Record<string, unknown>[] = roughWeek()): Promise<ReadingsMock> {
  const activities = someCardio();
  const mock: ReadingsMock = { answer: { status: 200, json: { days, activities, activities_since: '2020-01-01', problems: [], requests: { used: 7, limit: 30 } } }, ownKey: false, requests: [] };
  await page.route('**/health', (route) => route.fulfill({ json: { ok: true, providers: [], garmin_key: mock.ownKey } }));
  await page.route('**/garmin/readings', (route) => {
    mock.requests.push(JSON.parse(route.request().postData() ?? '{}'));
    return route.fulfill({ status: mock.answer.status, json: mock.answer.json });
  });
  return mock;
}
