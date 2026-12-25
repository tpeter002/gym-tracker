import { HeartPulse } from 'lucide-react';
import { useMemo, useState } from 'react';
import { dayTime } from '../../lib/days';
import { readingsProblem, usesReadings } from '../../lib/readings';
import { daily, fmtSleep, fmtTimeOfDay, hrvTrend, patterns, statements } from '../../lib/recovery';
import type { TrendPoint } from '../../lib/recovery';
import { useSignal } from '../../lib/signal';
import type { AppState, Reading } from '../../lib/types';
import { fmtCount, fmtDate, fmtDateTime, fmtNumber } from '../../lib/units';
import { LineChart } from '../../ui/Chart';
import { Segmented } from '../../ui/controls';
import { EmptyState, Link, Page, Section, ValueRow } from '../../ui/layout';
import { FetchButton, PatternRow, SourceList, Sources, StatementRow } from './parts';

const RANGES = [
  { value: 'month', label: '1M', days: 31 },
  { value: 'quarter', label: '3M', days: 92 },
  { value: 'all', label: 'All', days: null },
] as const;
type Range = (typeof RANGES)[number]['value'];

function Trend({ title, points, unit, format }: { title: string; points: TrendPoint[]; unit?: string; format?: (value: number) => string }) {
  return (
    <div className="chart-block">
      <h3 className="chart-title">{title}</h3>
      {points.length > 1
        ? <LineChart label={title} unit={unit} format={format} points={points} />
        : <p className="chart-note">Not enough readings in this range to draw a trend.</p>}
    </div>
  );
}

const newestWith = (readings: readonly Reading[], read: (reading: Reading) => unknown): Reading | undefined =>
  [...readings].reverse().find((reading) => read(reading) !== null);

/** What a Garmin watch measured, what it means for lifting, and what went together with it in the log. */
export function Recovery({ state }: { state: AppState }) {
  const problem = useSignal(readingsProblem);
  const [range, setRange] = useState<Range>('quarter');
  const readings = state.readings; // oldest first, as they are kept
  const said = useMemo(() => statements(readings), [readings]);
  const found = useMemo(() => patterns(readings, state.workouts), [readings, state.workouts]);

  const days = RANGES.find((option) => option.value === range)!.days;
  const since = days === null ? -Infinity : Date.now() - days * 86_400_000;
  const trends = useMemo(() => ({
    hrv: hrvTrend(readings, since),
    sleep: daily(readings, (reading) => (reading.sleepSeconds === null ? null : reading.sleepSeconds / 3600), since),
    resting: daily(readings, (reading) => reading.restingHR, since),
    asleep: daily(readings, (reading) => (reading.sleepStart === null ? null : reading.sleepStart / 60), since),
  }), [readings, range]);

  if (readings.length === 0) {
    const setUp = usesReadings(state);
    return (
      <Page title="Recovery" back="/analysis" trailing={setUp ? <FetchButton /> : undefined}>
        <EmptyState icon={<HeartPulse size={48} aria-hidden />} title="No Readings Yet">
          {setUp ? (
            <p>Nothing has come from Garmin yet. The watch has to sync with Garmin Connect first; then fetch again.</p>
          ) : (
            <p>
              Sleep, overnight HRV and resting heart rate from a Garmin watch, with what they mean for lifting.
              Set it up under <Link to="/settings">Settings → Garmin readings</Link>.
            </p>
          )}
          {problem && <p className="error-text" role="status">{problem}</p>}
        </EmptyState>
      </Page>
    );
  }

  const newest = readings[readings.length - 1];
  const sleep = newestWith(readings, (reading) => reading.sleepSeconds);
  const hours = newestWith(readings, (reading) => reading.sleepStart ?? reading.sleepEnd);
  const hrv = newestWith(readings, (reading) => reading.hrv);
  const resting = newestWith(readings, (reading) => reading.restingHR);
  const stress = newestWith(readings, (reading) => reading.stress);
  const battery = newestWith(readings, (reading) => reading.batteryHigh);
  const on = (reading: Reading) => (reading.id === newest.id ? '' : ` · ${fmtDate(dayTime(reading.id))}`);

  return (
    <Page title="Recovery" back="/analysis" trailing={<FetchButton />}>
      {problem && <p className="banner" role="status">{problem}</p>}

      <Section title="What it means" aside={fmtDate(dayTime(newest.id))}>
        {said.map((statement) => <StatementRow key={statement.id} statement={statement} />)}
      </Section>

      <Section
        title="Latest readings"
        footer={
          <>
            The watch's HRV is an estimate — in one study about 10% off a chest strap's — so read the trend, not the
            number. Stress and Body Battery are Garmin's own summaries of the same heart signal as HRV, not a second
            opinion, which is why nothing above is built on them. <Sources ids={['dial2025', 'firstbeat2014', 'garminHrv']} />
          </>
        }
      >
        {sleep && (
          <ValueRow
            label="Sleep"
            value={`${fmtSleep(sleep.sleepSeconds!)}${sleep.sleepScore !== null ? ` · score ${fmtNumber(sleep.sleepScore, 0)}` : ''}${on(sleep)}`}
          />
        )}
        {hours && <ValueRow label="Asleep" value={`${fmtTimeOfDay(hours.sleepStart!)}–${fmtTimeOfDay(hours.sleepEnd!)}${on(hours)}`} />}
        {hrv && <ValueRow label="Overnight HRV" value={`${fmtNumber(hrv.hrv!, 0)} ms${hrv.hrvStatus ? ` · Garmin: ${hrv.hrvStatus}` : ''}${on(hrv)}`} />}
        {resting && <ValueRow label="Resting heart rate" value={`${fmtNumber(resting.restingHR!, 0)} bpm${on(resting)}`} />}
        {stress && <ValueRow label="Stress" value={`${fmtNumber(stress.stress!, 0)} of 100${on(stress)}`} />}
        {battery && (
          <ValueRow
            label="Body Battery"
            value={`${battery.batteryLow !== null ? `${fmtNumber(battery.batteryLow, 0)}–` : ''}${fmtNumber(battery.batteryHigh!, 0)}${on(battery)}`}
          />
        )}
      </Section>

      <Section title="Trends">
        <div className="chart-block">
          <Segmented label="Range" value={range} options={RANGES} onChange={setRange} />
        </div>
        <Trend title="HRV, 7-night average" unit="ms" points={trends.hrv} />
        <Trend title="Sleep" unit="h" points={trends.sleep} />
        <Trend title="Resting heart rate" unit="bpm" points={trends.resting} />
        {trends.asleep.length > 1 && <Trend title="Fell asleep at" format={(hours) => fmtTimeOfDay(hours * 60)} points={trends.asleep} />}
      </Section>

      <Section
        title="In your own log"
        footer={
          <>
            These set your own days against each other. They show what went together, not what caused what: such days
            differ in other ways too, and a handful of sessions proves little. <Sources ids={['daza2018']} />
          </>
        }
      >
        {found.map((pattern) => <PatternRow key={pattern.id} pattern={pattern} />)}
      </Section>

      <SourceList
        ids={[...said.flatMap((statement) => statement.sources), ...found.flatMap((pattern) => pattern.sources), 'dial2025', 'firstbeat2014', 'garminHrv']}
      >
        {fmtCount(readings.length, 'day')} of readings, fetched from your Garmin account through your analyzer
        {state.settings.readingsFetchedAt > 0 ? ` (last on ${fmtDateTime(state.settings.readingsFetchedAt)})` : ''} and
        kept in this browser only.
      </SourceList>
    </Page>
  );
}
