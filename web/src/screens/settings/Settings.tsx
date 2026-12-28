import { CircleCheck, CircleX, Download, FileSpreadsheet, FolderInput, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { changeSettings } from '../../lib/actions';
import { analyzerOnline, isBlockedAsMixedContent, isReachable } from '../../lib/analyzer';
import { BackupError, parseBackup, restoreBackup } from '../../lib/backup';
import type { Backup } from '../../lib/backup';
import { cloudConfig } from '../../lib/cloud/config';
import { expectRemovals } from '../../lib/cloud/session';
import { STANDARDS_OPTIONS } from '../../lib/ranks';
import { fmtRest, REST_CHOICES } from '../../lib/rest';
import { getState, replaceState } from '../../lib/store';
import type { AppState } from '../../lib/types';
import { fmtCount, fmtDate, fmtDateTime } from '../../lib/units';
import { Segmented, Spinner, Switch } from '../../ui/controls';
import { downloadStrongCSV, saveBackup } from '../../ui/downloads';
import { LinkRow, Page, Section } from '../../ui/layout';
import { ConfirmDialog } from '../../ui/overlays';
import { Account } from './Account';
import { Connections } from './Connections';
import { GarminReadings } from './GarminReadings';
import { ShareFromOtherApps } from './ShareFromOtherApps';
import { readText, UNITS } from './shared';
import type { Note } from './shared';
import { VideoModel } from './VideoModel';

const SCALES = [{ value: 'rpe', label: 'RPE' }, { value: 'rir', label: 'RIR' }] as const;

function RestSelect({ label, value, choices, onChange }: { label: string; value: number; choices: readonly number[]; onChange: (seconds: number) => void }) {
  return (
    <label className="row">
      {label}
      <select className="field" value={String(value)} onChange={(event) => onChange(Number(event.target.value))}>
        {/* A length saved by hand or by another version stays selectable. */}
        {[...new Set([...choices, value])].sort((a, b) => a - b).map((seconds) => (
          <option key={seconds} value={String(seconds)}>{seconds === 0 ? 'Off' : fmtRest(seconds)}</option>
        ))}
      </select>
    </label>
  );
}

export function Settings({ state }: { state: AppState }) {
  const { settings } = state;
  const [connection, setConnection] = useState<'unknown' | 'checking' | 'ok' | 'failed'>('unknown');
  const [checked, setChecked] = useState(0);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [backupNote, setBackupNote] = useState<Note | null>(null);
  const backupInput = useRef<HTMLInputElement>(null);

  const testConnection = async () => {
    const address = settings.analyzerURL;
    setConnection('checking');
    const online = await isReachable(address);
    // The address was edited while the answer was on its way: it says nothing about the one shown now.
    if (getState().settings.analyzerURL !== address) return;
    analyzerOnline.set(online);
    setConnection(online ? 'ok' : 'failed');
    setChecked((count) => count + 1);
  };

  const chooseBackup = async (file: File | undefined) => {
    if (!file) return;
    setBackupNote(null);
    try {
      setBackup(parseBackup(await readText(file)));
    } catch (error) {
      setBackupNote({ text: error instanceof BackupError ? error.message : "Couldn't read that file.", isError: true });
    }
  };

  const blocked = isBlockedAsMixedContent(settings.analyzerURL, document.baseURI);
  const hasFinished = state.workouts.some((workout) => workout.endedAt !== null);

  return (
    <Page title="Settings" back="/">
      {cloudConfig && <Account />}

      <Section
        title="Logging"
        footer="RPE rates how hard a set was out of 10; RIR counts the reps you had left. They're two views of the same thing (RIR = 10 − RPE), so you can switch any time."
      >
        <div className="row">
          Weight unit
          <Segmented label="Weight unit" value={settings.unit} options={UNITS} onChange={(unit) => changeSettings({ unit })} />
        </div>
        <div className="row">
          Effort scale
          <Segmented label="Effort scale" value={settings.effort} options={SCALES} onChange={(effort) => changeSettings({ effort })} />
        </div>
      </Section>

      <Section
        title="Rest between sets"
        footer="Ticking a set off starts the countdown at the top of the workout. Tap it there for more time or to skip it. Compound lifts are those that use several joints, such as squats, presses and rows; any exercise can have a length of its own, in its menu."
      >
        <RestSelect label="Rest timer" value={settings.restSeconds} choices={REST_CHOICES} onChange={(restSeconds) => changeSettings({ restSeconds })} />
        {settings.restSeconds > 0 && (
          <RestSelect
            label="After compound lifts"
            value={settings.compoundRestSeconds}
            choices={REST_CHOICES.filter((seconds) => seconds > 0)}
            onChange={(compoundRestSeconds) => changeSettings({ compoundRestSeconds })}
          />
        )}
        {settings.restSeconds > 0 && (
          <Switch label="Sound when the rest is over" checked={settings.restSound} onChange={(restSound) => changeSettings({ restSound })} />
        )}
      </Section>

      <Section title="Ranks" footer="Ranks compare your best set of each lift with strength standards for your body weight. Off hides them everywhere.">
        <div className="row">
          Standards
          <Segmented label="Strength standards" value={settings.rankStandards} options={STANDARDS_OPTIONS} onChange={(rankStandards) => changeSettings({ rankStandards })} />
        </div>
      </Section>

      <Section
        title="Data"
        footer={backupNote
          ? <span className={backupNote.isError ? 'error-text' : undefined}>{backupNote.text}</span>
          : cloudConfig
            ? 'A backup is everything of yours in one file, to keep or to take elsewhere. Restoring one replaces what is in your account, on all your devices.'
            : "Everything is kept in this browser, on this device. Clearing the browser's website data deletes it, so download a backup now and then — it is also how you move to another browser or device."}
      >
        <LinkRow to="/settings/import">
          <FolderInput className="row-icon" size={22} aria-hidden />
          Import from Strong
        </LinkRow>
        <button className="row accent" onClick={saveBackup}>
          <Download size={22} aria-hidden />
          Download Backup
          <span className="row-value small">{settings.lastBackupAt > 0 ? `Last: ${fmtDate(settings.lastBackupAt)}` : 'None yet'}</span>
        </button>
        <button className="row accent" onClick={() => backupInput.current?.click()}>
          <Upload size={22} aria-hidden />
          Restore Backup…
        </button>
        <button className="row accent" disabled={!hasFinished} onClick={() => downloadStrongCSV(state)}>
          <FileSpreadsheet size={22} aria-hidden />
          Export CSV (Strong Format)
        </button>
        <input
          ref={backupInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Backup file"
          onChange={(event) => {
            void chooseBackup(event.target.files?.[0]);
            event.target.value = ''; // so choosing the same file again still fires
          }}
        />
      </Section>

      <Section
        title="Video analyzer"
        footer={blocked
          ? "This page is loaded over https, so the browser won't let it call an http address. Open the app from the analyzer's own address instead."
          : cloudConfig
            ? "The analyzer from this project's server folder downloads a saved video and names the exercises in it. It runs on a computer of your own; enter its https address here. Without one, everything but identifying videos works."
            : "The analyzer from this project's server folder downloads a saved video and names the exercises in it. Leave the address empty when you opened this app from the analyzer itself; otherwise enter where it runs."}
      >
        <div className="row">
          <input
            className="field"
            type="url"
            inputMode="url"
            aria-label="Analyzer address"
            placeholder={cloudConfig ? 'https://…' : 'This site'}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={settings.analyzerURL}
            onChange={(event) => {
              changeSettings({ analyzerURL: event.target.value });
              setConnection('unknown');
            }}
          />
        </div>
        <button className="row accent" disabled={connection === 'checking'} onClick={() => void testConnection()}>
          <span className="grow">Test Connection</span>
          {connection === 'checking' && <Spinner />}
          {connection === 'ok' && <span className="ok-text"><CircleCheck size={18} aria-hidden />Connected</span>}
          {connection === 'failed' && <span className="bad-text"><CircleX size={18} aria-hidden />Not reachable</span>}
        </button>
      </Section>

      <ShareFromOtherApps settings={settings} />

      <VideoModel settings={settings} checked={checked} />

      {/* Above the Garmin Connect sign-in, which is for sending workouts: whoever comes with a key should meet its field first. */}
      <GarminReadings state={state} checked={checked} />

      <Connections settings={settings} />

      {backup && (
        <ConfirmDialog
          title="Replace everything with this backup?"
          message={`The backup${backup.exportedAt ? ` from ${fmtDateTime(backup.exportedAt)}` : ''} has ${fmtCount(backup.state.workouts.length, 'workout')}. What is in ${cloudConfig ? 'your account' : 'this browser'} now will be overwritten.`}
          actions={[{
            label: 'Replace',
            destructive: true,
            run: () => {
              // Said in the question above: the account is replaced too, so syncing doesn't ask again.
              if (cloudConfig) expectRemovals();
              replaceState(restoreBackup(state, backup));
              setBackupNote({ text: `Restored ${fmtCount(backup.state.workouts.length, 'workout')} from the backup.`, isError: false });
            },
          }]}
          onClose={() => setBackup(null)}
        />
      )}
    </Page>
  );
}
