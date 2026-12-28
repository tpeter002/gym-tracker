# Gym Tracker — web version

The same workout log as the iPhone app, in a browser: start or repeat a workout, log sets with weight,
reps and RPE/RIR, search ~200 exercises or add your own, track body weight, import a Strong export, and
turn saved workout videos into exercises on a "to try" list.

It is its own program. It shares no code and no data with the iPhone app — only the video analyzer in
`../server`, which both can call.

What it does that the iPhone app doesn't yet:

- **Up next** on the home screen: the routine you have gone longest without — what a rotation such as
  push / pull / legs calls for next — with a button that repeats your last session of it. Workouts count
  as the same routine when they share a name you gave them or at least half their exercises, so it also
  works if you never name workouts. It looks at the last eight weeks and needs a routine to have been
  done twice.
- **To try today** inside a workout: the exercises from your saved videos that fit what you are training
  — the workout already has an exercise for the same muscle, or at least a third of it is about the same
  part of the body (legs, push, pull). They are offered with one tap each, never added by themselves.
- **Ranks**: every lift gets a rank, and so does the lifter — see [Ranks](#ranks).
- **Routines** saved on purpose, a **rest timer**, and **editing a finished workout** — see
  [Routines](#routines), [Rest timer](#rest-timer) and [Editing a finished workout](#editing-a-finished-workout).
- **One dumbbell or both**: each logged dumbbell exercise says how its weights were typed in — see
  [Dumbbell weights](#dumbbell-weights).
- **A plate calculator** for barbell exercises — see [Plate calculator](#plate-calculator).
- **Personal bests** celebrated as they happen — see [Personal bests](#personal-bests).
- **A note when an exercise has stopped going up** — see [Standing still](#standing-still).
- **A calendar** on the History tab — see [Calendar](#calendar).
- **Analysis**: what the log and a Garmin watch add up to — sets per muscle, effort, load and rest,
  stalled lifts, body weight, recovery, cardio and steps, each line with the study it rests on — see
  [Analysis](#analysis).
- **A short workout** for a busy week, and **notes on lifts** that training studies found to differ —
  see [Short workout](#short-workout) and [Notes on lifts](#notes-on-lifts).
- **Sharing from other apps** without a share extension — see
  [Sharing from Instagram, TikTok or YouTube](#sharing-from-instagram-tiktok-or-youtube).
- **Choosing the model** that names a video's exercises, per browser — see [Saving videos](#saving-videos).
- **Strava and Garmin Connect**: a finished workout can be sent to both — see
  [the analyzer's README](../server/README.md#sending-workouts-to-strava-and-garmin-connect).

## Run it

Needs Node 22.12 or newer and, to serve it the way shown here, what the analyzer needs
(`brew install ffmpeg uv` — it won't start without ffmpeg). Browsers: Safari 17+, Chrome 114+,
Firefox 125+ — tested in Chromium and WebKit, not in Firefox.

```sh
cd web
npm install
npm run build
uv run ../server/analyzer.py     # serves the app and the analyzer
```

Open `http://localhost:8787`. From another device on the same Wi-Fi, use the `http://<your-mac>.local:8787`
address the analyzer prints.

Without the analyzer (and without ffmpeg or uv), `npm run preview` serves the app alone at
`http://localhost:4173`. Everything works except what the analyzer does: videos are saved as links and
you name their exercises yourself, and nothing is shared in or sent out.

`npm run dev` is the development server (it forwards analyzer calls to a running `analyzer.py`).

## Where your data is

In the browser's own storage (IndexedDB) — per browser, per device, per address. The browser talks
only to your analyzer, and to YouTube for a video's still image. The analyzer in turn passes a video's
frames to the model service you chose and, only if you switch that on, finished workouts to Strava and
Garmin Connect. An API key entered under Settings → Video model is kept in the browser too; it is
left out of backups and goes only to your analyzer, which uses it for that one request. The same
holds for a Garmin key (Settings → Garmin readings), and what is fetched with it — sleep, HRV, resting
heart rate, runs, rides and swims — stays in this browser: it is in no backup and goes to no account.

- **Settings → Download Backup** saves everything as one JSON file; **Restore Backup** loads it, replacing
  what is there. That is also how you move between browsers, devices or addresses.
- The Workout tab **reminds** you to download one: once five workouts have been finished since the
  last backup, or a single one has gone two weeks without. **Remind Me Later** keeps it away for a
  week. Restoring a backup counts as having one, as of the day the file was made. Settings shows when
  the last one was downloaded. A copy with accounts never reminds: the log is kept elsewhere already.
- **Settings → Export CSV (Strong Format)** writes the finished workouts as a table in the layout
  Strong exports today — one row per set, semicolons between the columns, the unit in the header — for
  apps that read Strong's files, or for a spreadsheet. Weights are in the unit the app shows, and
  dumbbells are written one at a time, as Strong counts them. **Import from Strong** reads the file
  back; reading it into another app has not been tried.
- Clearing the browser's website data deletes the log. Safari can also remove a site's data when it
  hasn't been opened for seven days; a site added to the Home Screen is not affected.

### With accounts

The same app can be built so that people sign in and their log follows them from device to device,
hosted for a handful of people on Firebase's free plan. That takes a Firebase project and a few
settings; [`../cloud/README.md`](../cloud/README.md) has the steps, what protects the data, and what
people are told about where it is kept. In short: the browser's storage stays the copy the app works
from (so it still opens without a connection), each account's records are also kept in a database only
that person can read through the app, a workout in progress stays on its device until it is finished,
and signing out removes the account's data from the device.

A build without those settings — `npm run build`, as above — contains none of it.

## On a phone

- **At home:** the address above works as it is, including video identification. The page comes from the
  Mac each time, so it only opens while the Mac is reachable.
- **At the gym:** put the `dist` folder on any static https host (GitHub Pages, Netlify, Cloudflare
  Pages…), open it once, then Share → Add to Home Screen. From then on it opens without a connection.
  Browsers allow that only over https, which is why the Mac's `http://` address can't do it. Opening
  without a connection is tested in Chromium; it has not been tried on an iPhone yet.
- **Updates:** a new build reaches the phone the next time the app is opened with a connection, and
  takes over at once. A copy that is already open — on a Home Screen it can stay open for days — says
  "A new version of the app is ready" with a **Reload** button, and asks the server for one when it
  comes back to the front, at most once an hour. Reloading loses nothing: what is logged is saved
  already, a workout in progress included.
- A hosted copy can't call an `http://` analyzer (browsers block that). Either identify videos from the
  Mac's address and move the result with a backup, or run the analyzer behind https and enter its address
  under Settings → Video analyzer; the analyzer then needs `ALLOWED_ORIGINS=https://<where the app is
  hosted>` and its https name in `ALLOWED_HOSTS`
  ([its settings](../server/README.md#other-settings)). Of that second route only the analyzer's
  response headers have been tested.

## Saving videos

Saved Videos → **+**, then paste the link (text around it is fine). With the analyzer reachable the clip
is identified straight away and its exercises go onto the to-try list; otherwise it happens the next
time the app is open and the analyzer answers.

Which model names the exercises is the analyzer's choice (see
[its README](../server/README.md#choosing-the-model)) unless you make it here:
**Settings → Video model** picks the service — Claude, Z.ai, OpenRouter or Gemini — and the model, with
suggestions from the analyzer (for OpenRouter, its current list with prices, free ones first). Leave the
key field empty to use the key the analyzer has, or enter your own. Each saved video shows which model
identified it, and **Identify Again** asks whichever model is selected now.

### Sharing from Instagram, TikTok or YouTube

A web page can't appear in the iPhone share sheet, and a Shortcut can't hand a link to an app on the
Home Screen either — it can only open Safari, which keeps its data apart. So the link goes through the
analyzer: a Shortcut in the share sheet posts it to an inbox that belongs to one copy of the app, and
that copy collects it the next time it is open (and identifies it straight away).

**Settings → Share from other apps** shows the address of that inbox, with a button to copy it. Open
Settings in the copy you actually use — the one on the Home Screen has a different inbox from a Safari
tab. Then, once, in the Shortcuts app:

1. New shortcut → add the action **Get Contents of URL** and paste the address as its URL.
2. In the action's options: Method **POST**, Request Body **JSON**, one text field named `url` whose
   value is the variable **Shortcut Input**.
3. In the shortcut's details switch on **Show in Share Sheet**; name it "Gym Tracker".

From then on: Share → Gym Tracker in any app. The phone has to reach the analyzer at that moment, so
on the Mac's `http://` address this works on the home Wi-Fi while the Mac is awake. Tested by posting
to the inbox the way a Shortcut does; the Shortcut itself has not been run on a phone yet.

Two other ways in:

- Opening `<app address>/?url=<link>` saves the link — handy as a bookmark in the browser the app runs in.
- On Android, an installed copy is listed in the share sheet (`share_target` in the manifest). Untested.

## Routines

"Up next" works your routines out from what you have been doing. To make one on purpose, open a
finished workout and choose **Save as Routine…** from its menu. It then has a row of its own on the
Workout tab with a **Start** button, which repeats that workout — the same exercises and sets, last
time's numbers on offer — under the routine's name.

A routine is that one workout kept as a pattern; it does not follow what you do afterwards. To bring
it up to date, save a newer workout under the same name: there is one routine per name, and the
sheet says which workout it is moving from. **Rename Routine…** and **Remove from Routines** are in
the same menu; deleting the workout removes the routine with it.

## Rest timer

Ticking a set off starts a countdown beside **Finish**. A tap on it adds 30 seconds or skips it; when
it runs out it says "Rest over" for a few seconds and goes away. **Settings → Rest between sets**
sets its length — three minutes unless changed, and five after compound lifts, the ones that use
several joints — switches it off, and switches its sound. Which lifts are compound goes by the
exercise's name (`isCompound` in `src/lib/exercises.ts`).

An exercise can have a length of its own. In a running
workout it is **Rest Between Sets…** in the exercise's menu (•••); it is also in the exercise's
editor, and shown on its page. It is kept with the exercise, so every later workout rests as long
after it. **Off** gives that exercise no rest at all, and an exercise given a length keeps its rest
even when the timer is switched off in Settings; **As in Settings** puts it back.

The sound is two short beeps, scheduled when the rest starts — browsers only let a page make sound in
answer to a tap. It can only be heard while the app is on screen: a phone that locks, or another app
in front, stops the page. It was tested with a stand-in for the browser's sound, not by ear and not
on an iPhone; a phone's silent switch should silence it like any other page's sound. Where the
browser can vibrate the phone (not on an iPhone) it does that too.

## Editing a finished workout

A finished workout's page has **Edit Workout** in its menu. It opens the workout in the same screen
it was logged in: change a number, add or remove a set or an exercise, rename it, and move its start
or change when it ended. **Done** keeps the changes — as does leaving the page any other way —
and **Cancel** puts everything back as it was. As when finishing, only ticked sets are kept.

The "Previous" column shows the session before the one being edited. Records, ranks and "Up next"
follow the change by themselves; a copy already sent to Strava or Garmin Connect does not.

## Personal bests

A set that beats everything you have done before in that exercise is told on the spot, in the same
place as a rank-up: **Best set yet** for the highest estimated one-rep max so far, **Heaviest yet**
for the most weight when a heavy set doesn't beat that estimate, **Most reps yet** for a set without
weight. On a finished workout's page those sets carry a small trophy.

- It is measured against the workouts before that one and the sets above it, working sets only, and
  dumbbells count one at a time however they were typed in.
- The first time an exercise is done there is nothing to beat, so nothing is celebrated.
- A set that also climbs a rank is told as the rank-up alone.
- A finished workout shows only the bests that still stood when it ended: of two sets that each beat
  the last, the later one.

## Calendar

The History tab opens with a month: the days that were trained are filled in, today is ringed, and a
tap on a trained day opens its workout — or lists them, on a day with more than one. The arrows step
back as far as the log goes. Below it, **Workouts per week** draws the last twelve weeks as bars. Weeks
begin on Monday, and a workout belongs to the day it was started on.

## Standing still

When an exercise has gone six sessions in a row without a step up, the app says so: "No better set
in the last 6 sessions" under the exercise's name in a running workout, and among its records on its
own page, with the date of the last step up.

- A step up is a session with a working set better than everything before that session: a higher
  estimated one-rep max, more weight, more reps without weight — or more reps than ever at a weight
  used before, which is how progress past twelve reps shows.
- Irregular training doesn't trigger it: the sessions without a step up have to stretch over at least
  four weeks, and the last six of them lie within the last twelve.
- In a running workout the note goes away the moment a better set is ticked.
- The note leads to **Analysis → Stalled Lifts**, which shows what changed along with it — see
  [Analysis](#analysis).

## Short workout

For a week with time for one session, the Workout tab offers a **Short Workout** (`src/lib/short.ts`):
the fewest of your own lifts that cover every muscle you have been training, six at most, two sets
each. In a review of the research, younger adults kept their strength and size for up to 32 weeks on
one session a week and one set per exercise as long as the weight stayed the same; older ones may
need more to keep their size. One lift stands for a muscle here, where the studies mostly had several, hence two sets.

- Only lifts done in at least two sessions of the last eight weeks are considered. A muscle counts as
  covered by the lift filed under it, and half by one that helps; core and forearms get no lift of
  their own.
- Each time the lift that adds the most is taken; of two that add the same, the one done more often,
  or else the compound one.
- It is offered when that comes to three lifts or more and no workout is running.

## Notes on lifts

Where a training study found a real difference between two ways of working the same muscle — seated
and lying leg curls, for instance — both exercises say so: in full on their page, and in one line in a
running workout until the first set is ticked (`src/lib/variants.ts`). Only studies that trained people
for weeks and measured the muscle count, not readings of muscle activity, and a pair that came out
the same gets no note. Each is a single small study and marked as thin evidence.

## Analysis

The **Analysis** tab reads the log and a Garmin watch's readings together and says what they mean, in
seven areas. Each has a line on the tab itself and a page behind it. One rule holds for all of them:
**what the app says rests on published research**, with the source linked beside it, and is marked
*thin evidence* where the studies are few, small or about other people than lifters. The sources are
in one place, `src/lib/sources.ts`; each area's thresholds are at the top of its file in `src/lib`.

Left out on purpose, because the research does not support them: injury risk worked out from training
load, telling anyone to plan a light week, and a single score for "today's form". None of it is
medical advice.

- **Sets per Muscle** (`volume.ts`): working sets a week for each muscle, averaged over the last four
  weeks and set against the four before. A set counts in full for the muscle the exercise is filed
  under and half for those that help, which is the way of counting that fitted 67 studies best. *Which*
  muscles help in which lift is this app's own list (`INDIRECT_RULES`), not a study's. Under five sets
  is pointed out, and so is a fall of a third or more; core and forearms are shown but never pointed
  out, because they work in nearly everything. Hip adductors count under Glutes & Hips. Exercises filed
  under no muscle are listed, with a button for the one their name suggests.
- **Effort** (`effort.ts`): how close to failure sets end. A set without an RPE counts as **8.5** — an
  assumption, said to be one, and changeable on the page. A set to failure is never assumed: only what
  was typed in as RPE 10 (0 RIR) counts.
- **Load and Rest** (`load.ts`): both are about the strength of a lift; size goes by the weekly sets of
  the muscle, whichever lifts they come from. A set is *heavy* from 80% of the lift's max on, which is
  estimated from its best set of the twelve weeks up to that session. Rests are measured from one tick
  to the next in workouts logged as they happen, warm-ups aside; gaps under 20 seconds or over 15
  minutes are not taken for rests, and nothing is said before there are eight. Under two minutes on
  compound lifts, or one on the others, is pointed out as thin evidence. A long rest never is.
- **Stalled Lifts** (`plateaus.ts`): for each exercise that has [stood still](#standing-still), what
  changed along with it — its sets and sessions, all the sets for the muscle, how many were heavy, its
  place in the session, sets to failure, sleep, HRV, body weight, cardio — since the last step up against as long a time before it (twelve weeks
  at most). It is what went together, not what caused it, and is worded that way. A lift that always
  comes in the last third of the session is told so, though that is no change.
- **Body Weight** (`bodyweight.ts`): weigh-ins, how fast they move, and the lifts beside them. Lifts are
  compared by the median of their sessions' best sets, for exercises done at least twice in both
  stretches. Pull-ups, dips and the like are left out: the log has only the weight added to the body.
- **Recovery** — [below](#recovery).
- **Cardio and Steps** (`cardio.ts`): runs, rides, swims, walks and rowing the watch recorded, against the WHO's
  150 to 300 minutes a week (a vigorous minute counts as two); how many came within three hours of
  lifting; and how the lifts went the day after. Strength training, yoga and climbing recorded by the
  watch are not counted. Steps are the average of the last four weeks without today, from seven days
  with a count on: under 5,000 is pointed out, because the curve of steps against the risk of dying
  bends between about 5,000 and 7,000. That is about health, from studies that only watched people.

## Recovery

**Analysis → Recovery** shows what a Garmin watch measured — sleep, overnight HRV, resting heart rate,
stress, Body Battery — and says what it means for lifting. Setting it up is one key, under
**Settings → Garmin readings** (how to make it is in
[the analyzer's README](../server/README.md#reading-a-garmin-watchs-measurements)). The app then
fetches by itself when it is opened within reach of the analyzer: the last four months the first
time, the days around the newest one after that. Garmin limits how often it may be asked, so once
last night's sleep has arrived it doesn't ask again until the next day, and until then every four
hours at most; the analyzer has a ceiling of its own on top. A browser that already had readings when
the app learned to read activities, bedtimes or steps goes back over the four months once more.

The rules (`src/lib/recovery.ts`):

- **Sleep.** A night under six hours is a short one. One costs at most a few percent of strength;
  two in a row, or three in a week, are said to add up, on compound lifts above all.
- **HRV** is never read from one night, which moves too much by chance. The average of the last
  seven nights (at least three of them measured) is set against your own usual range: the four weeks
  before that week, give or take half a standard deviation, with at least fourteen nights measured.
  Being below it is marked as thin evidence: the studies are small and about endurance and
  team-sport athletes, not lifters.
- **Resting heart rate** counts as raised when it has been two standard deviations above the same
  four weeks' mean for two days running — a deviation never taken as less than a beat and a half.
- **Bedtimes** are read over seven nights, at least five of them measured: moving by half an hour or less
  is regular, by an hour and a half or more irregular. That is about long-term health, from two
  studies that only watched people, and is marked as thin; neither is about lifting.
- **In your own log:** how your lifts went after your shorter nights and after your lower-HRV nights
  (each session's top sets against the same lifts' last three sessions), and what the night after a
  training day looked like next to the night after a rest day. Each comparison needs five days on
  each side and says whether the gap is more than chance alone produces. They are associations, and
  are worded that way.

What it deliberately does not say, because the research does not support it: that a normal HRV
means the muscles are ready, that planning lifting by HRV builds more strength, or anything built on
stress and Body Battery — they are Garmin's summaries of the same heart signal as HRV, shown but not
interpreted.

## Plate calculator

A barbell exercise in a running workout has **Plate Calculator** in its menu (•••). It opens on the
weight of the set that is up next — what is typed into the first unticked row, or what that row did
last time — and shows the plates for each end of the bar, heaviest first. The weight and the bar
(20, 15 or 10 kg; 45, 35 or 15 lb) can be changed there; nothing in the workout changes.

It reckons with the common plates — 25, 20, 15, 10, 5, 2.5 and 1.25 kg, or 45, 35, 25, 10, 5 and
2.5 lb — as many of each as it takes, and says what is left over when a weight can't be made with
them. The bar chosen is remembered until the app is closed.

## Dumbbell weights

Dumbbell weights get typed in two ways — one dumbbell, or the pair together — sometimes by the same
person. Every logged dumbbell exercise carries a small button that says which: **Per dumbbell** or
**Both dumbbells**. It is on the exercise in a running workout, on a finished workout's page, and on
each session of the exercise's own page, so old sessions can be put right too.

The numbers themselves are never rewritten; the button changes how they are read:

- A new workout counts an exercise the way it was counted last time, and the "Previous" column (and
  what a tick takes over from it) is said the current workout's way.
- On the exercise's page, records and the top-set chart read every session the way the latest one
  was counted. The chart names the reps with the weight: "31.5 kg × 10".
- Volume and ranks count one dumbbell, whichever way a session was typed in.
- Workouts sent to Strava and Garmin Connect carry the numbers as typed; an exercise counted as
  the pair says so in the description ("— both dumbbells together").

One dumbbell is the default, which is how Strong exports them.

## Ranks

The **Ranks** tab gives every lift a rank, from Iron through Bronze, Silver, Gold, Platinum and Diamond
to Legend, with three steps to each tier. A rank compares your best working set with what strong
lifters of your body weight manage:

- **Lifts with weight** are ranked by estimated one-rep max (weight × (1 + reps ÷ 30), reps counted up
  to twelve) as a multiple of body weight. Legend begins at about 2× body weight on the bench press,
  2.7× in the squat and 3× in the deadlift for men; Gold at 55% of that.
- **Bodyweight exercises** — pull-ups, push-ups, dips and the like — are ranked by reps in one set,
  and weight added on top counts.
- **Your own exercises** are ranked when their name contains a library movement done with the same
  equipment: "Paused Bench Press (Barbell)" is measured as a barbell bench press. Holds, carries,
  cardio and anything the library has no yardstick for stay unranked.

It needs two things, both on the Ranks page: which standards to measure against (men's or women's;
**Off** hides ranks everywhere) and a body weight — the latest weigh-in under Analysis → Body Weight is used, so the same
lift counts for more at a lower body weight. The overall rank is the average of your best push, pull
and leg lift; a part of the body with nothing ranked counts as zero.

**By body part** shows the same ranks on the body: shoulders, chest, back, biceps, triceps, forearms,
core, glutes, quads, hamstrings and calves each take the rank of their best lift, in a list (strongest
first) and on a drawing of the body from the front and the back, each part in its tier's colour and
the ones with nothing ranked as outlines. A lift counts for the one muscle the exercise is listed
under, so a bench press colours the chest and not the triceps. The drawing is made in code
(`src/ui/BodyMap.tsx`).

In a running workout each ranked lift shows its emblem, and a set that lifts it a step is celebrated
on the spot. A finished workout's page shows, for each of its lifts, the rank as it stood once that
workout was done — and "Up from Gold II" or "First rank" where the workout earned it. (Past ranks
are measured against today's body weight, like all the others.) The emblems are drawn in code
(`src/ui/RankBadge.tsx`); the animation is switched off for anyone who has asked their device to
reduce motion.

The yardsticks live in `src/lib/standards.ts`, one line per exercise; its header says where the
numbers come from and how rough they are. Change a line if a rank feels off.

## Tests

```sh
npm run typecheck                      # the app and its tests
npm test                               # the logic, in Node (Vitest)
npx playwright install chromium webkit # once
npm run test:e2e                       # the built app in desktop Chromium and iPhone-sized WebKit
```

`tests/unit` and `tests/e2e` have one file per feature. `tests/unit/colours.test.ts` is the odd one out: it
works out, from the stylesheet's colour tokens, the contrast of every text colour on the backgrounds it is
used on, light and dark, and fails when one drops below 4.5:1. The browser tests stand in for the analyzer
themselves, so they need neither the Mac service nor an API key; opening without a connection is
tested in Chromium only. `tests/cloud` is the version with accounts; it runs against Firebase's
emulators, started from [`../cloud`](../cloud/README.md#tests) with `npm run test:e2e` there. `tests/fixtures/backup-v1.json` is a backup in the format people have on
disk: a change that stops it restoring is a change that breaks their files. The analyzer's own tests are described in
[its README](../server/README.md#tests).

## Code

- `src/lib` — data and logic, no interface, one module per subject; `types.ts` describes what is
  stored, `store.ts` holds the state and `db.ts` writes it to IndexedDB. `readings.ts` fetches the
  watch's readings and activities; `analysis.ts` gathers what the areas of the Analysis tab say.
- `src/lib/cloud` — accounts: `records.ts` (what of the state belongs in an account), `sync.ts` (keeping
  a device and an account in step), `session.ts` (who is signed in, and when to sync), `firebase.ts`
  (the only file that knows the service is Firebase). `src/screens/cloud` is the sign-in.
- `src/screens` — one file per page; `src/ui` — shared pieces (page frame, sheets, menus, chart, emblems).
- `sw.template.js` — the service worker; `vite.config.ts` fills in the list of built files.
