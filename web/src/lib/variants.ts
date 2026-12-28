import { normalizeName } from './exercises';
import type { SourceId } from './sources';

// Where a training study found a real difference between two ways of working
// the same muscle: weeks of training, with the muscle measured before and
// after. Muscle-activation readings don't count, and pairs that came out the
// same are left out (cable or dumbbell lateral raises, Larsen 2025) — there is
// nothing to choose by. Every one of these is a single small study.

export interface VariantNote {
  id: string;
  /** For the running workout: one line. */
  short: string;
  /** For the exercise's page. */
  text: string;
  sources: SourceId[];
}

interface Rule extends VariantNote {
  is: RegExp;
  not?: RegExp;
}

const LEG_CURL = 'Twenty adults trained one leg seated and the other lying for 12 weeks: the hamstrings grew 14% seated and 9% lying.';
const TRICEPS = 'Twenty-one adults trained one arm overhead and the other at the side for 12 weeks: the triceps grew 20% overhead and 14% at the side, with less weight.';
const CALVES = 'Fourteen adults trained one leg standing and the other seated for 12 weeks: the two large calf muscles grew 9% and 12% standing and hardly at all seated. The deeper soleus grew the same either way.';
const CURLS = 'Twenty-one adults trained one arm each way for 12 weeks: the biceps itself grew 22% with incline and 19% with preacher curls, the brachialis under it 17% and 21%. The upper arm as a whole came out the same, so this is only a choice between the two.';
const INCLINE = 'In 47 untrained men the top of the chest thickened more in eight weeks of incline than of flat pressing; the two lower places measured, and strength, came out the same.';

/** The plain squat with a bar, or in a Smith machine, which is what was studied. */
const OTHER_SQUATS = /split|pistol|sissy|jump|hack|box|bodyweight|goblet|pendulum|belt|front/;

const RULES: Rule[] = [
  { id: 'legCurlLying', is: /\bleg curls?\b/, not: /seated|standing|nordic/, short: 'Seated leg curls grew the hamstrings more: 14% against 9%', text: LEG_CURL, sources: ['maeo2021'] },
  { id: 'legCurlSeated', is: /\bseated leg curls?\b/, short: 'Grew the hamstrings more than lying leg curls: 14% against 9%', text: LEG_CURL, sources: ['maeo2021'] },
  { id: 'tricepsSide', is: /\bpush ?downs?\b/, not: /\blat\b/, short: 'Extensions overhead grew the triceps more: 20% against 14%', text: TRICEPS, sources: ['maeo2023'] },
  { id: 'tricepsOverhead', is: /\boverhead\b.*\bextensions?\b/, short: 'Grew the triceps more than pushing down: 20% against 14%', text: TRICEPS, sources: ['maeo2023'] },
  { id: 'calvesSeated', is: /\bseated calf raises?\b/, short: 'Standing raises grew the large calf muscles far more', text: CALVES, sources: ['kinoshita2023'] },
  { id: 'calvesStanding', is: /\bstanding calf raises?\b/, short: 'Grew the large calf muscles far more than seated raises', text: CALVES, sources: ['kinoshita2023'] },
  {
    id: 'squatDepth', is: /\bsquats?\b/, not: OTHER_SQUATS, short: 'Going all the way down grew the glutes more: 7% against 2%',
    text: 'Seventeen men squatted all the way down or half way for ten weeks: full squats grew the glutes 7% against 2% and the inner thighs 6% against 3%. The front of the thigh grew about 5% either way.',
    sources: ['kubo2019'],
  },
  {
    id: 'squatRectus', is: /\bsquats?\b/, not: OTHER_SQUATS, short: 'Leaves out part of the front of the thigh, which leg extensions grow',
    text: 'In 63 women the rectus femoris, the muscle down the middle of the thigh, grew 11–18% in eight weeks of leg extensions and 2–8% with squats in a Smith machine; low on the outer thigh the squats did better. The two add to each other.',
    sources: ['kassiano2026'],
  },
  {
    id: 'legExtension', is: /\bleg extensions?\b/, short: 'Leaning back grew the middle of the thigh more than sitting upright',
    text: 'Twenty-two untrained men did one leg leaning back (the hip at 40°) and the other sitting upright (90°) for ten weeks: the rectus femoris grew more leaning back, the outer thigh the same.',
    sources: ['larsen2025'],
  },
  {
    id: 'hipThrust', is: /\bhip thrusts?\b/, short: 'Grew the glutes as much as squats, which grew the thighs as well',
    text: 'In 34 untrained people hip thrusts and squats grew the glutes alike over nine weeks. Squats grew the front and inside of the thigh more; each lift got stronger mostly at itself.',
    sources: ['plotkin2023'],
  },
  { id: 'benchIncline', is: /\bincline\b.*\b(bench press|chest press)\b/, short: 'Grew the top of the chest more than flat pressing', text: INCLINE, sources: ['chaves2020'] },
  { id: 'benchFlat', is: /\bbench press\b/, not: /incline|decline|close grip/, short: 'For the top of the chest, incline pressing grew it more', text: INCLINE, sources: ['chaves2020'] },
  { id: 'curlIncline', is: /\bincline\b.*\bcurls?\b/, short: 'Grew the biceps itself a little more than preacher curls: 22% against 19%', text: CURLS, sources: ['kobayashi2026'] },
  { id: 'curlPreacher', is: /\bpreacher curls?\b/, short: 'Grew the brachialis, under the biceps, more than incline curls: 21% against 17%', text: CURLS, sources: ['kobayashi2026'] },
];

/** What training studies found about this lift against another for the same muscle; the first is the one to show where there is room for one. */
export function variantNotes(name: string): VariantNote[] {
  const text = normalizeName(name);
  return RULES
    .filter(({ is, not }) => is.test(text) && !not?.test(text))
    .map(({ id, short, text: said, sources }) => ({ id, short, text: said, sources }));
}
