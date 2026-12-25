import { CircleAlert, CircleCheck, Info, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { fetchReadings, fetching } from '../../lib/readings';
import type { Pattern } from '../../lib/recovery';
import { useSignal } from '../../lib/signal';
import { shortCite, SOURCES } from '../../lib/sources';
import type { SourceId, Statement } from '../../lib/sources';
import { Spinner } from '../../ui/controls';
import { Section } from '../../ui/layout';

// What the pages of the Analysis tab share.

const TONE_ICONS = { watch: CircleAlert, ok: CircleCheck, info: Info } as const;
const TONE_CLASSES = { watch: 'warm', ok: 'ok-icon', info: 'secondary' } as const;
const STATE_NOTES: Record<Pattern['state'], string> = {
  clear: 'More than chance',
  unclear: 'Could be chance',
  few: 'Too few days yet',
};

/** The studies a line rests on, as links. */
export function Sources({ ids }: { ids: readonly SourceId[] }) {
  if (ids.length === 0) return null;
  return (
    <span className="insight-sources">
      {ids.map((id) => (
        <a key={id} href={SOURCES[id].url} target="_blank" rel="noreferrer" title={SOURCES[id].cite}>{shortCite(id)}</a>
      ))}
    </span>
  );
}

export function StatementRow({ statement }: { statement: Statement }) {
  const Icon = TONE_ICONS[statement.tone];
  return (
    <div className="row insight">
      <Icon className={TONE_CLASSES[statement.tone]} size={22} aria-hidden />
      <div className="grow">
        <h3>{statement.title}</h3>
        <p>{statement.text}</p>
        {(statement.evidence === 'thin' || statement.sources.length > 0) && (
          <p className="insight-foot">
            {statement.evidence === 'thin' && <span className="badge muted">Thin evidence</span>}
            <Sources ids={statement.sources} />
          </p>
        )}
      </div>
    </div>
  );
}

/** What went together in the person's own log, and how sure that is. */
export function PatternRow({ pattern }: { pattern: Pattern }) {
  return (
    <div className="row insight">
      <div className="grow">
        <h3>{pattern.title}</h3>
        <p>{pattern.text}</p>
        <p className="insight-foot">
          <span className={pattern.state === 'clear' ? 'badge' : 'badge muted'}>{STATE_NOTES[pattern.state]}</span>
          <Sources ids={pattern.sources.filter((id) => id !== 'daza2018')} />
        </p>
      </div>
    </div>
  );
}

/** Every study a page names, in full. */
export function SourceList({ ids, children }: { ids: readonly SourceId[]; children?: ReactNode }) {
  const cited = [...new Set(ids)];
  if (cited.length === 0) return null;
  return (
    <Section title="Sources" footer={<>{children} None of this is medical advice.</>}>
      {cited.map((id) => (
        <a key={id} className="row accent small" href={SOURCES[id].url} target="_blank" rel="noreferrer">{SOURCES[id].cite}</a>
      ))}
    </Section>
  );
}

/** Asks Garmin for what has come since the last time. */
export function FetchButton() {
  const busy = useSignal(fetching);
  return (
    <button className="icon-button" aria-label="Fetch readings" disabled={busy} onClick={() => void fetchReadings()}>
      {busy ? <Spinner /> : <RefreshCw size={22} aria-hidden />}
    </button>
  );
}
