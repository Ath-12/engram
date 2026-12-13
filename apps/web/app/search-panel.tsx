'use client';

import { useState, type FormEvent } from 'react';
import { maxQueryLength, type DashboardResult } from './search-model';
import { SearchResults } from './search-results';

type SearchState =
  | { status: 'idle' | 'searching' }
  | { status: 'error'; message: string }
  | { status: 'complete'; result: DashboardResult };

export function SearchPanel({
  demo,
  samples,
}: {
  demo: boolean;
  samples: string[];
}) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const searching = state.status === 'searching';

  async function search(value: string) {
    if (searching) return;
    setState({ status: 'searching' });
    try {
      const response = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: value }),
      });
      const payload = await response.json();
      setState(
        response.ok
          ? { status: 'complete', result: payload }
          : {
              status: 'error',
              message:
                payload.message ??
                'Search is temporarily unavailable. Try again.',
            },
      );
    } catch {
      setState({
        status: 'error',
        message: 'Search is temporarily unavailable. Try again.',
      });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(query);
  }

  return (
    <>
      <form onSubmit={submit} className="search-box" aria-label="Memory search">
        <label htmlFor="search-query">What are you working on?</label>
        <div className="search-controls">
          <input
            id="search-query"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={maxQueryLength}
            required
            autoComplete="off"
            aria-describedby={demo ? 'demo-search-hint' : undefined}
          />
          <button className="primary" disabled={searching} type="submit">
            Search
          </button>
        </div>
        {demo && (
          <p className="demo-hint" id="demo-search-hint">
            Try a sample query from the demo library.
          </p>
        )}
        {samples.length > 0 && (
          <div className="samples" aria-label="Sample searches">
            {samples.map((sample) => (
              <button
                type="button"
                key={sample}
                disabled={searching}
                onClick={() => {
                  setQuery(sample);
                  void search(sample);
                }}
              >
                {sample}
              </button>
            ))}
          </div>
        )}
      </form>
      <div
        role="status"
        className={searching ? 'search-status' : 'visually-hidden'}
      >
        {searching
          ? 'Searching the library…'
          : state.status === 'complete'
            ? state.result.notes.length
              ? `${state.result.notes.length} notes found.`
              : (state.result.empty_reason ?? 'No matching notes.')
            : ''}
      </div>
      {state.status === 'error' && (
        <p role="alert" className="search-error">
          {state.message}
        </p>
      )}
      {state.status === 'complete' && <SearchResults result={state.result} />}
    </>
  );
}
