# Ideas

Not decided, not scheduled. Everything down to "Others" is the owner's; the rest came up while
building.

## Exercises compared by goal, on evidence

Choose what you train for — in Settings, a few goals such as looking better (muscle size), getting
stronger, moving well (function), and flexibility — and let the app say which exercises serve that
goal best. Two exercises for the same muscle are not interchangeable: a barbell bench press is the
choice for moving heavy weight, while for a bigger-looking chest an incline dumbbell press may be the
better pick.

**The condition:** everything it says has to rest on research, with the source shown. That makes
this mostly a research task before it is a programming one.

- A literature pass per goal and muscle: what long-term studies (not only muscle-activation
  readings) say about size, what specificity says about strength, what there is on range of motion
  and training at long muscle lengths, and how good that evidence is.
- A table next to `web/src/lib/standards.ts`: per exercise and goal, a rating, a one-line reason and
  the citation. Where the evidence is thin or mixed, say so instead of rating.
- In the app: goals in Settings; the exercise picker and "To try today" favouring what fits; an
  exercise's page saying what it is good for, and why.
- Start with the twenty or so lifts people actually log, not the whole library.

## A signal when progress has stopped — built, without the advice

An exercise that has gone six sessions without a better set says so, on its page and in a running
workout (`web/src/lib/progress.ts`; the rule is in the web README under "Standing still").

What it does not do yet is suggest a change — another rep range, a lighter week, a variant that
serves the same goal. That ties into the idea above and carries its condition: what it says has to
rest on research, with the source shown.

## Food: a connection to Yazio

Bring what was eaten — calories, protein, carbohydrate, fat, and when — next to the training log.

**What is known** (looked up in November 2026, not tried):

- Yazio has no official API. What exists is its apps' own undocumented backend, and unofficial
  clients written against it (`juriadams/yazio`, `yazio-exporter` and others) whose authors warn
  that it can change without notice. Using it means handing the app a Yazio password.
- The official way out is Apple Health: Yazio can write nutrition there. A web page cannot read
  Apple Health; the iPhone app in `ios/` could. So this idea either revives the iPhone app, or goes
  through a Shortcut that reads Health and posts a day's totals somewhere the web app can fetch
  them — the way shared videos arrive today.
- Yazio's own export is said to be a PDF or CSV for paying users; not confirmed.

**First step:** switch on Yazio → Apple Health on the phone and look at what actually lands in
Health: totals per day, or each meal with its time? The two ideas below need the times.

## Meals timed around training

Line up when to eat with when the workout is: how long before, what after.

- Needs a workout's time before it happens. The app only knows past sessions, so it would have to
  learn the usual days and hours from history ("Up next" already guesses the routine) or be told.
- Needs meal times, which is the Yazio question above — or it gives general guidance only.
- The condition from the goals idea applies: what it says has to rest on research, with the
  source shown, and say where the evidence is thin (it is for exact timing). It is guidance for a
  healthy adult, not dietary advice.

## Carbohydrate suggestion for training days

On a day with a hard session planned, suggest how much carbohydrate to aim for, and when.

- Same two needs: knowing the day's training in advance, and body weight (already logged).
- Same condition: the numbers come from sports-nutrition guidelines, cited, with the range they
  give rather than one figure. Loading in the strict sense is an endurance practice; for lifting
  the question is closer to "enough on heavy days", and the note should say so.
- Works without Yazio as a plain suggestion; with it, it could compare the suggestion with what
  was eaten.

## A calendar and charts — the calendar is built, on History

The History tab opens with a month calendar — trained days marked, a tap opening the day's workout —
and workouts per week for the last twelve weeks (`web/src/screens/HistoryCalendar.tsx`).

Still open:

- **Where it lives.** The idea was the home page; it was put on History because the Workout tab on
  a phone is already the list of routines and things to try, and History is where "what has been"
  is. Moving it is a matter of where the component is placed — the owner's call.
- **The other chart:** the overall rank over time. (Sets per muscle by week and body weight have
  theirs on the Analysis tab.)

## Ranks by body part — built

Each part of the body takes the rank of its best lift, shown as a list and on a drawing of the body
on the Ranks page (`web/src/ui/BodyMap.tsx`). What it does not do yet: count a compound lift for
more than the one muscle it is listed under, or say which part lags behind the others and what
would bring it up — the second ties into the goals idea above.

## Watching a lift: skeleton tracking and a form rating

Point the phone at a squat, deadlift, bench press or overhead press and have the web app follow the
body and rate the lift — all of it on the phone, nothing sent anywhere.

**What it would cost in money:** nothing. The model runs in the browser on the phone's own
processor and graphics chip.

**What it would take** — a rough guess, nothing here has been tried:

- *The tracking is the easy part.* Google's MediaPipe Pose Landmarker runs in a web page (33 points
  on the body, per frame); the model file is a few megabytes to some thirty, depending on how
  accurate. No measurement of it in iPhone Safari was found — reports of around 30 frames a second
  are for the native version, with slow-downs from heat after some minutes. Analysing a clip that
  was recorded first, instead of live, sidesteps both speed and heat, and is the place to start.
- *A day or two* for a trial: pick a recorded clip, draw the skeleton over it, see how well it
  holds up from the side at gym distances. This decides whether the rest is worth doing.
- *One to two weeks* for something useful on the squat and the deadlift: counting reps, depth
  (hip against knee), tempo, the path of the bar (followed at the wrists), left-right evenness.
  *Another one to two* for the bench press — lying down, half hidden by the bench, the hardest of
  the four to see — and the overhead press.
- *The rating is the hard part, and it is a research task like the goals idea.* What counts as good
  has to be defined and sourced per lift. And one camera with 33 points sees joints, not the spine:
  the thing most people want checked on a deadlift, a rounding lower back, is exactly what it
  cannot reliably see. It can say "not deep enough" or "the bar drifted forward"; it cannot say
  "your back is safe".
- Smaller costs: the site's security policy has to allow the model's code to run (WebAssembly),
  the files add to what the browser stores for offline use, the camera needs the https address,
  and tests need recorded sequences of points rather than a camera.

## Garmin: the watch's data — sleep, HRV, resting heart rate, cardio and steps are built

The Analysis tab shows what a Garmin watch measured and says what it means for lifting, each line
with its source (the web README has the rules under "Analysis" and "Recovery"; the analyzer's README
has how the key is made). It reads with Garmin's own Personal API, through the analyzer.

Sleep, HRV and resting heart rate have been read from a real account; **activities and steps have not
yet** —
`uv run server/analyzer.py --garmin-shapes` shows whether a real account's answers follow the
specification on Garmin's documentation page. Garmin has request limits and publishes no figure, so the analyzer stops at 30 a day
(its README has the reasoning). Whatever is added below has to fit under that.

**Still open**

- *A workout's heart rate:* average, peak and calories, and the curve with the sets marked on it —
  from the activity the watch recorded over the same time. The Personal API lists activities and
  hands out their FIT files. When a set was ticked is recorded since December 2026 (`doneAt`), which
  marking sets on a curve needs; workouts from before that, and imported ones, don't have it. The FIT
  file sent to Garmin still spreads the sets evenly over the workout and could use those moments.
- *Runs, rides and swims on the History calendar,* next to the gym days. They are fetched and shown
  under Analysis → Cardio and Steps, not on the calendar.
- *Body weight* from Garmin Connect, if weigh-ins are kept there (the Personal API reads them).
- *One activity or two.* If the watch records the session as well, sending the app's file leaves two
  activities in Garmin Connect. The other way round — writing the app's sets onto the watch's
  activity — exists only in the unofficial `garminconnect` library that sending already uses; the
  Personal API cannot write.
- *The line on the Workout tab.* What is outside the usual range is said on the Analysis tab and its
  pages; the place it would be seen before training is the Workout tab.
- *More to compare in the log:* the night after leg days against other days, resting heart rate the
  morning after, training load by week against the week's HRV. Each needs more days than a few
  months give, and each more comparison makes a chance finding likelier.
- *Readings on every device:* they are kept per browser, out of backups and accounts on purpose.
  Syncing them means health data in the account's database, which the person running a copy can
  open in its console — the encryption idea in [README.md](README.md) would have to come first.
- *Other watches.* Apple Health holds sleep, resting heart rate and HRV for an Apple Watch (and from
  Garmin Connect everything but HRV), but a web page cannot read Health — the iPhone app could.
- *Heart rate live, during a workout:* not from a web page on an iPhone, as far as known (its
  browser has no Bluetooth for pages). The iPhone app could listen to the watch's broadcast.

## Food — not now

Protein and energy are what the research ties most closely to muscle gained beside the training itself,
and the app knows nothing of them. The smallest useful version: grams of protein a day against body
weight, typed in or read from another app. Put off by the owner in December 2026. Decided against at
the same time: showing the watch's VO2max.

## Others

- **A routine built from scratch, and one that keeps up.** A routine is a finished workout saved
  under a name; it can't be put together without doing it once, and it doesn't follow later
  sessions unless a newer workout is saved under the same name.
- **Rest timer, further:** a way to be told when the phone is locked (a web page can't; the iPhone
  app could).
- **Supersets.**
- **Friends' ranks side by side.** Agreed as worth doing; it needs accounts, so it follows the
  hosting work in [README.md](README.md).
- **Apple Health:** the iPhone app could write finished workouts to it (Health has no place for
  exercises or sets, so only the fact and the duration).
