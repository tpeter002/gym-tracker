import { useEffect, useState } from 'react';
import { changeSettings } from '../../lib/actions';
import { analyzerInfo } from '../../lib/analyzer';
import { cloudConfig } from '../../lib/cloud/config';
import { dayTime } from '../../lib/days';
import { fetchReadings, fetching, forgetReadings, garminRequests, readingsProblem } from '../../lib/readings';
import { useSignal } from '../../lib/signal';
import { update } from '../../lib/store';
import type { AppState } from '../../lib/types';
import { fmtDate, fmtDateTime } from '../../lib/units';
import { Spinner } from '../../ui/controls';
import { LinkRow, Section, ValueRow } from '../../ui/layout';
import { ConfirmDialog } from '../../ui/overlays';

const KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken';

/** The key that lets the analyzer read a Garmin watch's measurements, and what has been fetched with it. */
export function GarminReadings({ state, checked }: { state: AppState; checked: number }) {
  const { settings, readings } = state;
  const busy = useSignal(fetching);
  const problem = useSignal(readingsProblem);
  const requests = useSignal(garminRequests);
  const [analyzerHasKey, setAnalyzerHasKey] = useState(false);
  const [fetched, setFetched] = useState(false);
  const [asking, setAsking] = useState(false);

  // Asked once, and again after a connection test — not on every letter typed into the address.
  useEffect(() => {
    let current = true;
    void analyzerInfo(settings.analyzerURL).then((info) => current && setAnalyzerHasKey(info?.garminKey === true));
    return () => {
      current = false;
    };
  }, [checked]);

  const hasKey = settings.garminKey.trim() !== '' || analyzerHasKey;
  const fetchNow = async () => {
    setFetched(false);
    setFetched(await fetchReadings());
  };

  return (
    <Section
      title="Garmin readings"
      footer={
        <>
          Sleep, overnight HRV and resting heart rate from a Garmin watch, and what they mean for lifting, under Analysis;
          runs, rides and swims as well.
          It reads with Garmin's own Personal API: make a key at{' '}
          <a href={KEY_PAGE} target="_blank" rel="noreferrer">connect.garmin.com/app/settings/personalApiToken</a> — it can
          only read, and lasts up to a year. The key stays in this browser (backups leave it out) and is sent to your analyzer
          with each fetch, which asks Garmin. What it fetches is kept in this browser only: in no backup{cloudConfig ? ', and not in your account' : ''}.
          {problem && <span className="footer-note error-text" role="status">{problem}</span>}
          {!problem && fetched && <span className="footer-note ok-text" role="status">
            Fetched.{requests && ` Garmin was asked ${requests.used} times in the last 24 hours; the analyzer stops at ${requests.limit}, to stay clear of its limits.`}
          </span>}
        </>
      }
    >
      <label className="row">
        Garmin key
        <input
          className="field right"
          type="password"
          placeholder={analyzerHasKey ? "Using the analyzer's key" : 'Your Garmin key'}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={settings.garminKey}
          onChange={(event) => changeSettings({ garminKey: event.target.value })}
        />
      </label>
      <button className="row accent" disabled={busy || !hasKey} onClick={() => void fetchNow()}>
        <span className="grow">Fetch Now</span>
        {busy && <Spinner />}
        {!busy && <span className="row-value small">{settings.readingsFetchedAt > 0 ? `Last: ${fmtDateTime(settings.readingsFetchedAt)}` : 'Never'}</span>}
      </button>
      {readings.length > 0 && (
        <>
          <ValueRow
            label="In this browser"
            value={`${readings.length} ${readings.length === 1 ? 'day' : 'days'}, from ${fmtDate(dayTime(readings[0].id))}`}
          />
          <LinkRow to="/analysis/recovery">Open Recovery</LinkRow>
        </>
      )}
      {(readings.length > 0 || settings.garminKey !== '') && (
        <button className="row destructive" onClick={() => setAsking(true)}>Remove Key and Readings</button>
      )}
      {asking && (
        <ConfirmDialog
          title="Remove the key and the readings?"
          message="They are removed from this browser. Garmin keeps what the watch measured; the key itself is deleted in Garmin Connect, where it was made."
          actions={[{ label: 'Remove', destructive: true, run: () => { update(forgetReadings); readingsProblem.set(null); setFetched(false); } }]}
          onClose={() => setAsking(false)}
        />
      )}
    </Section>
  );
}
