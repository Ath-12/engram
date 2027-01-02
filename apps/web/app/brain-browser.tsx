'use client';
import Link from 'next/link';
import { useState } from 'react';
import { brainTitle, unsortedMainBrain } from './map-model';

type Brain = { id: string; name: string; searchable_note_count: number };
export function BrainBrowser({
  brains,
  main = false,
}: {
  brains: Brain[];
  /** The person's own brains, which stay in the order that they chose. */
  main?: boolean;
}) {
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState(false);
  const unsorted = brains.find((b) =>
    main ? b.id === unsortedMainBrain : b.name === 'Inbox',
  );
  const sorted = brains
    .filter((b) => b !== unsorted)
    .sort((a, b) =>
      main
        ? 0
        : b.searchable_note_count - a.searchable_note_count ||
          a.name.localeCompare(b.name),
    );
  const largest = Math.max(1, ...sorted.map((b) => b.searchable_note_count));
  const visible = sorted.filter((b) =>
    b.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  function card(brain: Brain) {
    const count = brain.searchable_note_count;
    const content = (
      <>
        <strong>{main ? brain.name : brainTitle(brain.name)}</strong>
        <span>
          {count} {count === 1 ? 'note' : 'notes'}
        </span>
        {brain !== unsorted && (
          <span className="brain-track" aria-hidden="true">
            <i style={{ width: (100 * count) / largest + '%' }} />
          </span>
        )}
      </>
    );
    // An empty main brain has nothing to open in the galaxy.
    return main && !count ? (
      <div className="brain-card">{content}</div>
    ) : (
      <Link
        prefetch={false}
        href={{ pathname: '/', query: { brain: brain.id } }}
        className="brain-card"
      >
        {content}
      </Link>
    );
  }
  return (
    <>
      {sorted.length > 0 && (
        <input
          type="search"
          placeholder="Filter brains"
          aria-label="Filter brains"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setAll(false);
          }}
        />
      )}
      {visible.length ? (
        <ul>
          {(all ? visible : visible.slice(0, 12)).map((b) => (
            <li key={b.id}>{card(b)}</li>
          ))}
        </ul>
      ) : (
        sorted.length > 0 && <p>No matching brains.</p>
      )}
      {visible.length > 12 && (
        <button
          className="primary"
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : 'Show all'}
        </button>
      )}
      {unsorted && <div className="unsorted">{card(unsorted)}</div>}
    </>
  );
}
