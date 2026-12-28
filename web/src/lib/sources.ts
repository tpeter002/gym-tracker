// What everything on the Analysis pages rests on, and the form it is said in.
//
// The rule for all of it: a statement rests on published research, the source
// is shown beside it, and where the research is thin, mixed or about other
// people than lifters, that is said too. The numbers quoted are from the
// papers' abstracts. What the research does not support is not said at all.

export const SOURCES = {
  plews2013: {
    cite: 'Plews et al. 2013, Sports Medicine — Training adaptation and heart rate variability in elite endurance athletes',
    url: 'https://doi.org/10.1007/s40279-013-0071-8',
  },
  plews2014: {
    cite: 'Plews et al. 2014, Int J Sports Physiol Perform — Monitoring training with heart-rate variability: how much compliance is needed for valid assessment?',
    url: 'https://doi.org/10.1123/ijspp.2013-0455',
  },
  buchheit2014: {
    cite: 'Buchheit 2014, Frontiers in Physiology — Monitoring training status with HR measures: do all roads lead to Rome?',
    url: 'https://doi.org/10.3389/fphys.2014.00073',
  },
  flatt2017: {
    cite: 'Flatt et al. 2017, J Sports Med Phys Fitness — Interpreting daily heart rate variability changes in collegiate female soccer players (10 players)',
    url: 'https://doi.org/10.23736/s0022-4707.16.06322-2',
  },
  flatt2019: {
    cite: 'Flatt et al. 2019, Sports — Heart rate variability, neuromuscular and perceptual recovery following resistance training (10 trained men)',
    url: 'https://doi.org/10.3390/sports7100225',
  },
  marasingha2022: {
    cite: 'Marasingha-Arachchige et al. 2022, J Sport Health Sci — Factors that affect heart rate variability following acute resistance exercise (26 studies)',
    url: 'https://doi.org/10.1016/j.jshs.2020.11.008',
  },
  manresa2021: {
    cite: 'Manresa-Rocamora et al. 2021, Int J Environ Res Public Health — Heart rate variability-guided training (8 trials, endurance)',
    url: 'https://doi.org/10.3390/ijerph181910299',
  },
  deOliveira2019: {
    cite: 'De Oliveira et al. 2019, Eur J Sport Sci — Individualized resistance training prescription with heart rate variability (20 untrained men)',
    url: 'https://doi.org/10.1080/17461391.2019.1572227',
  },
  knowles2018: {
    cite: 'Knowles et al. 2018, J Sci Med Sport — Inadequate sleep and muscle strength: implications for resistance training (17 studies)',
    url: 'https://doi.org/10.1016/j.jsams.2018.01.012',
  },
  craven2022: {
    cite: 'Craven et al. 2022, Sports Medicine — Effects of acute sleep loss on physical performance (69 publications)',
    url: 'https://doi.org/10.1007/s40279-022-01706-y',
  },
  radin2020: {
    cite: 'Radin et al. 2020, Lancet Digital Health — Wearable device data and surveillance of influenza-like illness (47,249 people)',
    url: 'https://doi.org/10.1016/S2589-7500(19)30222-5',
  },
  quer2020: {
    cite: 'Quer et al. 2020, PLOS ONE — Inter- and intraindividual variability in daily resting heart rate (92,457 people)',
    url: 'https://doi.org/10.1371/journal.pone.0227709',
  },
  pietila2018: {
    cite: 'Pietilä et al. 2018, JMIR Mental Health — Acute effect of alcohol intake on cardiovascular autonomic regulation during sleep (4,098 people)',
    url: 'https://doi.org/10.2196/mental.9519',
  },
  dial2025: {
    cite: 'Dial et al. 2025, Physiological Reports — Validation of nocturnal resting heart rate and heart rate variability in consumer wearables (536 nights)',
    url: 'https://doi.org/10.14814/phy2.70527',
  },
  firstbeat2014: {
    cite: 'Firstbeat Technologies 2014 — Stress and recovery analysis method based on 24-hour heart rate variability (white paper)',
    url: 'https://www.firstbeat.com/wp-content/uploads/2015/10/Stress-and-recovery_white-paper_20145.pdf',
  },
  garminHrv: {
    cite: "Garmin — HRV status, in the watch's manual",
    url: 'https://www8.garmin.com/manuals/webhelp/GUID-9D99A9D4-467A-4F1A-A0EA-023184FEA3DD/EN-US/GUID-9282196F-D969-404D-B678-F48A13D8D0CB.html',
  },
  daza2018: {
    cite: 'Daza 2018, Methods of Information in Medicine — Causal analysis of self-tracked time series data',
    url: 'https://doi.org/10.3414/ME16-02-0044',
  },
  huang2020: {
    cite: 'Huang et al. 2020, J Am Coll Cardiol — Sleep irregularity and risk of cardiovascular events (1,992 people, five years)',
    url: 'https://doi.org/10.1016/j.jacc.2019.12.054',
  },
  windred2024: {
    cite: 'Windred et al. 2024, Sleep — Sleep regularity is a stronger predictor of mortality risk than sleep duration (60,977 people)',
    url: 'https://doi.org/10.1093/sleep/zsad253',
  },
  schoenfeld2017: {
    cite: 'Schoenfeld et al. 2017, J Sports Sci — Dose-response relationship between weekly resistance training volume and increases in muscle mass (15 studies)',
    url: 'https://doi.org/10.1080/02640414.2016.1210197',
  },
  pelland2026: {
    cite: 'Pelland et al. 2026, Sports Medicine — The resistance training dose response: weekly volume and frequency (67 studies, 2,058 people)',
    url: 'https://doi.org/10.1007/s40279-025-02344-w',
  },
  bazValle2022: {
    cite: 'Baz-Valle et al. 2022, J Human Kinetics — Effects of different resistance training volumes on muscle hypertrophy (7 trials, trained young adults)',
    url: 'https://doi.org/10.2478/hukin-2022-0017',
  },
  bickel2011: {
    cite: 'Bickel et al. 2011, Med Sci Sports Exerc — Exercise dosing to retain resistance training adaptations in young and older adults (70 people)',
    url: 'https://doi.org/10.1249/mss.0b013e318207c15d',
  },
  robinson2024: {
    cite: 'Robinson et al. 2024, Sports Medicine — Proximity to failure, strength gain and muscle hypertrophy: a series of meta-regressions',
    url: 'https://doi.org/10.1007/s40279-024-02069-2',
  },
  refalo2024: {
    cite: 'Refalo et al. 2024, J Sports Sci — Similar hypertrophy with training to failure or with repetitions in reserve (18 trained people)',
    url: 'https://doi.org/10.1080/02640414.2024.2321021',
  },
  moran2017: {
    cite: 'Morán-Navarro et al. 2017, Eur J Appl Physiol — Time course of recovery following resistance training leading or not to failure (10 trained men)',
    url: 'https://doi.org/10.1007/s00421-017-3725-7',
  },
  halperin2022: {
    cite: 'Halperin et al. 2022, Sports Medicine — Accuracy in predicting repetitions to task failure (12 studies, 414 people)',
    url: 'https://doi.org/10.1007/s40279-021-01559-x',
  },
  steele2023: {
    cite: 'Steele et al. 2023, Res Q Exerc Sport — Long-term time-course of strength adaptation to minimal dose resistance training (14,690 people)',
    url: 'https://doi.org/10.1080/02701367.2022.2070592',
  },
  latella2020: {
    cite: 'Latella et al. 2020, J Strength Cond Res — Long-term strength adaptation: a 15-year analysis of powerlifting athletes (1,897 people)',
    url: 'https://doi.org/10.1519/jsc.0000000000003657',
  },
  murphy2022: {
    cite: 'Murphy & Koehler 2022, Scand J Med Sci Sports — Energy deficiency impairs resistance training gains in lean mass but not strength (meta-analysis)',
    url: 'https://doi.org/10.1111/sms.14075',
  },
  garthe2011: {
    cite: 'Garthe et al. 2011, Int J Sport Nutr Exerc Metab — Two different weight-loss rates, body composition and strength (24 elite athletes)',
    url: 'https://doi.org/10.1123/ijsnem.21.2.97',
  },
  helms2023: {
    cite: 'Helms et al. 2023, Sports Medicine Open — Small and large energy surpluses, strength, muscle and skinfold thickness (17 lifters)',
    url: 'https://doi.org/10.1186/s40798-023-00651-y',
  },
  iraki2019: {
    cite: 'Iraki et al. 2019, Sports — Nutrition recommendations for bodybuilders in the off-season (narrative review)',
    url: 'https://doi.org/10.3390/sports7070154',
  },
  who2020: {
    cite: 'Bull et al. 2020, Br J Sports Med — World Health Organization 2020 guidelines on physical activity and sedentary behaviour',
    url: 'https://doi.org/10.1136/bjsports-2020-102955',
  },
  momma2022: {
    cite: 'Momma et al. 2022, Br J Sports Med — Muscle-strengthening activities, major diseases and mortality (16 cohorts)',
    url: 'https://doi.org/10.1136/bjsports-2021-105061',
  },
  schumann2022: {
    cite: 'Schumann et al. 2022, Sports Medicine — Compatibility of concurrent aerobic and strength training (43 studies)',
    url: 'https://doi.org/10.1007/s40279-021-01587-7',
  },
  huiberts2024: {
    cite: 'Huiberts et al. 2024, Sports Medicine — Concurrent strength and endurance training: impact of sex and training status (59 studies, 1,346 people)',
    url: 'https://doi.org/10.1007/s40279-023-01943-9',
  },
  currier2023: {
    cite: 'Currier et al. 2023, Br J Sports Med — Resistance training prescription for muscle strength and hypertrophy (network meta-analysis, 178 strength studies)',
    url: 'https://doi.org/10.1136/bjsports-2023-106807',
  },
  lopez2021: {
    cite: 'Lopez et al. 2021, Med Sci Sports Exerc — Resistance training load effects on muscle hypertrophy and strength gain (28 studies, sets to failure)',
    url: 'https://doi.org/10.1249/mss.0000000000002585',
  },
  grgic2018: {
    cite: 'Grgic et al. 2018, Sports Medicine — Effects of rest interval duration in resistance training on measures of muscular strength (23 studies, 491 people)',
    url: 'https://doi.org/10.1007/s40279-017-0788-x',
  },
  schoenfeld2016: {
    cite: 'Schoenfeld et al. 2016, J Strength Cond Res — Longer interset rest periods enhance muscle strength and hypertrophy (21 trained men)',
    url: 'https://doi.org/10.1519/jsc.0000000000001272',
  },
  singer2024: {
    cite: 'Singer et al. 2024, Frontiers in Sports and Active Living — Give it a rest: inter-set rest interval duration and muscle hypertrophy (9 studies)',
    url: 'https://doi.org/10.3389/fspor.2024.1429789',
  },
  men2026: {
    cite: 'Men et al. 2026, Frontiers in Physiology — Longer versus shorter interset rest for strength adaptation (21 trials)',
    url: 'https://doi.org/10.3389/fphys.2026.2032957',
  },
  nunes2021: {
    cite: 'Nunes et al. 2021, Eur J Sport Sci — What influence does resistance exercise order have on strength gains and hypertrophy? (11 studies)',
    url: 'https://doi.org/10.1080/17461391.2020.1733672',
  },
  spiering2021: {
    cite: 'Spiering et al. 2021, J Strength Cond Res — Maintaining physical performance: the minimal dose of exercise needed (narrative review)',
    url: 'https://doi.org/10.1519/jsc.0000000000003964',
  },
  ding2025: {
    cite: 'Ding et al. 2025, Lancet Public Health — Daily steps and health outcomes in adults (57 studies)',
    url: 'https://doi.org/10.1016/s2468-2667(25)00164-1',
  },
  paluch2022: {
    cite: 'Paluch et al. 2022, Lancet Public Health — Daily steps and all-cause mortality (15 cohorts, 47,471 people)',
    url: 'https://doi.org/10.1016/s2468-2667(21)00302-9',
  },
  maeo2021: {
    cite: 'Maeo et al. 2021, Med Sci Sports Exerc — Hamstrings hypertrophy after training at long versus short muscle lengths (20 people, 12 weeks)',
    url: 'https://doi.org/10.1249/mss.0000000000002523',
  },
  maeo2023: {
    cite: 'Maeo et al. 2023, Eur J Sport Sci — Triceps hypertrophy after elbow extensions in the overhead versus neutral arm position (21 people, 12 weeks)',
    url: 'https://doi.org/10.1080/17461391.2022.2100279',
  },
  kinoshita2023: {
    cite: 'Kinoshita et al. 2023, Frontiers in Physiology — Calf hypertrophy after standing versus seated calf raises (14 untrained adults, 12 weeks)',
    url: 'https://doi.org/10.3389/fphys.2023.1272106',
  },
  kubo2019: {
    cite: 'Kubo et al. 2019, Eur J Appl Physiol — Effects of squat training with different depths on lower limb muscle volumes (17 men, 10 weeks)',
    url: 'https://doi.org/10.1007/s00421-019-04181-y',
  },
  plotkin2023: {
    cite: 'Plotkin et al. 2023, Frontiers in Physiology — Hip thrust and back squat training and gluteus hypertrophy (34 untrained people, 9 weeks)',
    url: 'https://doi.org/10.3389/fphys.2023.1279170',
  },
  larsen2025: {
    cite: 'Larsen et al. 2025, J Sports Sci — Hip flexion angle and quadriceps hypertrophy in the leg extension (22 untrained men, 10 weeks)',
    url: 'https://doi.org/10.1080/02640414.2024.2444713',
  },
  kassiano2026: {
    cite: 'Kassiano et al. 2026, J Strength Cond Res — Hypertrophy and strength after back squats and leg extensions (63 untrained women, 8 weeks)',
    url: 'https://doi.org/10.1519/jsc.0000000000005338',
  },
  chaves2020: {
    cite: 'Chaves et al. 2020, Int J Exerc Sci — Effects of horizontal and incline bench press (47 untrained men, 8 weeks)',
    url: 'https://doi.org/10.70252/fdnb1158',
  },
  kobayashi2026: {
    cite: 'Kobayashi et al. 2026, J Sports Sci — Elbow flexor hypertrophy after incline versus preacher curls (21 untrained adults, 12 weeks)',
    url: 'https://doi.org/10.1080/02640414.2026.2741751',
  },
  varovic2025: {
    cite: 'Varovic et al. 2025, Int J Sports Med — Does muscle length influence regional hypertrophy? (12 studies)',
    url: 'https://doi.org/10.1055/a-2615-4935',
  },
} as const;
export type SourceId = keyof typeof SOURCES;

/** "Plews et al. 2013" — a source's name short enough for a line of links. */
export const shortCite = (id: SourceId): string => SOURCES[id].cite.split(/,| — /)[0];


export type Tone = 'ok' | 'watch' | 'info';

/** One thing the app says about what was logged or measured, with what it rests on. */
export interface Statement<Id extends string = string> {
  id: Id;
  /** watch: worth a look. ok: nothing to act on. info: nothing can be said yet, or it is only background. */
  tone: Tone;
  title: string;
  text: string;
  /** thin: small studies, other athletes than lifters, or a convention rather than a finding. */
  evidence: 'solid' | 'thin';
  sources: SourceId[];
}

const TONE_ORDER: Record<Tone, number> = { watch: 0, ok: 1, info: 2 };
/** What is worth a look first; otherwise in the order given. */
export const byTone = <Said extends Statement>(said: readonly Said[]): Said[] =>
  [...said].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

/** One line for where there is room for no more: what is worth a look, or null when nothing is. */
export const watched = (said: readonly Statement[]): string | null =>
  said.filter((statement) => statement.tone === 'watch').map((statement) => statement.title).join(' · ') || null;
