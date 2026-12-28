import { brainTitle } from './map-model';
import type { DashboardResult } from './search-model';
import type { MapNote } from './map-model';

type Citation = DashboardResult['notes'][number]['source_references'][number];
type Proof = DashboardResult['proof'];
const numbers = new Intl.NumberFormat('en-US');
const percents = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

function clockLabel(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function citationLocator({ locator }: Citation) {
  if (locator.manual_locator) return locator.manual_locator;
  if (locator.start_ms !== undefined) {
    const start = clockLabel(locator.start_ms);
    return locator.end_ms !== undefined
      ? `${start}–${clockLabel(locator.end_ms)}`
      : start;
  }
  return `Passage ${locator.ordinal + 1} · bytes ${numbers.format(locator.start_byte)}–${numbers.format(locator.end_byte)}`;
}

function Citations({ citations }: { citations: Citation[] }) {
  if (!citations.length) return null;
  return (
    <ul className="citations" aria-label="Citations">
      {citations.map((citation) => (
        <li
          key={`${citation.source_id}:${citation.chunk_id}:${citation.locator.start_byte}:${citation.locator.end_byte}`}
        >
          <strong>{citation.source_label}</strong>
          <span>
            {[citation.locator.heading, citationLocator(citation)]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Baseline({
  label,
  baseline,
}: {
  label: string;
  baseline: Proof['whole_library_baseline'];
}) {
  const increase = baseline.tokens_saved < 0;
  const percentage = baseline.percent_saved;
  const tokenDelta = numbers.format(Math.abs(baseline.tokens_saved));
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {numbers.format(baseline.tokens)} <span>tokens</span>
      </dd>
      <dd
        className={increase ? 'proof-comparison increase' : 'proof-comparison'}
      >
        {percentage === null
          ? `${increase ? `${tokenDelta} more · ` : ''}Percentage unavailable`
          : `${tokenDelta} ${increase ? 'more' : 'saved'} (${percents.format(Math.abs(percentage))}%)`}
      </dd>
    </div>
  );
}

export function TokenSavings({ proof }: { proof: Proof }) {
  const saved = proof.whole_library_baseline.tokens_saved;
  const delta = numbers.format(Math.abs(saved));
  return (
    <details className="token-summary">
      <summary>
        {saved === 0
          ? 'These notes use as many tokens as the full library.'
          : 'These notes use ' +
            delta +
            ' ' +
            (saved > 0 ? 'fewer' : 'more') +
            ' tokens than the full library.'}{' '}
        <span>Token details</span>
      </summary>
      <TokenProof proof={proof} />
    </details>
  );
}

export function TokenProof({ proof }: { proof: Proof }) {
  return (
    <section aria-labelledby="proof-heading" className="proof">
      <h2 id="proof-heading">Token proof</h2>
      <dl>
        <div>
          <dt>Returned</dt>
          <dd>
            {numbers.format(proof.tokens_returned)} <span>tokens</span>
          </dd>
        </div>
        <Baseline
          label="Whole-library baseline"
          baseline={proof.whole_library_baseline}
        />
        <Baseline
          label={
            proof.contributing_brains_baseline
              ? 'Contributing brains'
              : 'Searched brain'
          }
          baseline={
            proof.contributing_brains_baseline ?? proof.searched_brain_baseline
          }
        />
      </dl>
    </section>
  );
}

export function NoteEvidence({
  note,
}: {
  note: Pick<MapNote, 'source_references' | 'open_contradictions'>;
}) {
  return (
    <>
      <Citations citations={note.source_references} />
      {note.open_contradictions.map((flag) => (
        <div key={flag.id} className="disagreement">
          <h3>Open disagreement</h3>
          {flag.other_claim ? (
            <>
              <p>{flag.other_claim.text}</p>
              {flag.rationale && <p className="rationale">{flag.rationale}</p>}
              <Citations citations={flag.other_claim.source_references} />
            </>
          ) : (
            <p>Flag {flag.id}</p>
          )}
        </div>
      ))}
    </>
  );
}

export function SearchResults({ result }: { result: DashboardResult }) {
  const { brain, route, proof, notes } = result;
  return (
    <div className="search-results">
      <TokenSavings proof={proof} />
      <section aria-labelledby="results-heading">
        <h2 id="results-heading">Ranked notes</h2>
        <p className="routing">
          {brain && (
            <>
              <strong>{brainTitle(brain.name)}</strong> ·{' '}
            </>
          )}
          {route.reason}
        </p>
        {notes.length ? (
          <ol className="notes">
            {notes.map((note) => (
              <li key={note.id} className="note" value={note.rank}>
                <p>{note.text}</p>
                <p className="score">
                  {brainTitle(note.brain_name)} · Similarity{' '}
                  {note.similarity.toFixed(2)}
                </p>
                <NoteEvidence note={note} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty">{result.empty_reason ?? 'No matching notes.'}</p>
        )}
      </section>
    </div>
  );
}
