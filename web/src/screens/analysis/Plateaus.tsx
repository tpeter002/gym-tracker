import { ArrowDownRight, ArrowUpRight, Equal } from 'lucide-react';
import { useMemo } from 'react';
import { plateaus, plateauStatements, plateauSummary } from '../../lib/plateaus';
import type { Factor, Plateau } from '../../lib/plateaus';
import type { AppState } from '../../lib/types';
import { LinkRow, Page, Section } from '../../ui/layout';
import { SourceList, Sources, StatementRow } from './parts';

const CHANGE_ICONS = { less: ArrowDownRight, more: ArrowUpRight, same: Equal } as const;
const CHANGE_WORDS = { less: 'less', more: 'more', same: 'about the same' } as const;

function FactorRow({ factor }: { factor: Factor }) {
  const Icon = CHANGE_ICONS[factor.change];
  return (
    <div className="row insight">
      <Icon className={factor.suspect ? 'warm' : 'secondary'} size={20} aria-label={CHANGE_WORDS[factor.change]} />
      <div className="grow">
        <h3 className="factor">
          <span>{factor.label}</span>
          <span className="factor-values">{factor.before} <span aria-label="then">→</span> {factor.since}</span>
        </h3>
        {factor.note && (
          <>
            <p>{factor.note}</p>
            <p className="insight-foot">
              {factor.thin && <span className="badge muted">Thin evidence</span>}
              <Sources ids={factor.sources} />
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function PlateauSection({ plateau, open }: { plateau: Plateau; open: boolean }) {
  // What points at a reason first, then the other changes, then what stayed as it was.
  const order = (factor: Factor) => (factor.suspect ? 0 : factor.change === 'same' ? 2 : 1);
  const factors = [...plateau.factors].sort((a, b) => order(a) - order(b));
  return (
    <Section label={plateau.exercise.name}>
      <LinkRow to={`/exercises/${plateau.exercise.id}`}>
        <span className="grow">
          <strong>{plateau.exercise.name}</strong>
          <span className="sub">{plateauSummary(plateau)}</span>
        </span>
      </LinkRow>
      {factors.length > 0 && (
        <details className="factors" open={open}>
          <summary className="row accent">The {plateau.compared} days before, and since</summary>
          {factors.map((factor) => <FactorRow key={factor.id} factor={factor} />)}
        </details>
      )}
    </Section>
  );
}

/** Lifts that have stopped going up, and what else changed meanwhile. */
export function Plateaus({ state }: { state: AppState }) {
  const found = useMemo(() => plateaus(state), [state]);
  const said = useMemo(() => plateauStatements(found), [found]);
  return (
    <Page title="Stalled Lifts" back="/analysis">
      <Section
        title="What it means"
        footer={found.length > 0 && 'Below is what changed along with each standstill, not what caused it: a log cannot tell that. The more things are compared, the likelier that one of them changed by chance.'}
      >
        {said.map((statement) => <StatementRow key={statement.id} statement={statement} />)}
      </Section>
      {found.map((plateau, index) => <PlateauSection key={plateau.exercise.id} plateau={plateau} open={index === 0} />)}
      <SourceList ids={[...said.flatMap((statement) => statement.sources), ...found.flatMap(({ factors }) => factors.flatMap((factor) => factor.sources))]} />
    </Page>
  );
}
