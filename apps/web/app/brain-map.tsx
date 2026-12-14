'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import {
  groupPoints,
  type MapBrain,
  type MapNote,
  type MapPoint,
  type MapSearchResult,
} from './map-model';
import { maxQueryLength } from './search-model';
import { NoteEvidence, TokenProof } from './search-results';
import './map.css';

const GalaxyScene = dynamic(() => import('./galaxy-scene'), {
  ssr: false,
  loading: () => (
    <p className="map-loading" role="status">
      Loading 3D map…
    </p>
  ),
});
const motionQuery = '(prefers-reduced-motion: reduce)';

function subscribeMotion(notify: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

function MapSearch({
  demo,
  samples,
  result,
  onResult,
  matches,
}: {
  demo: boolean;
  samples: string[];
  result: MapSearchResult | null;
  onResult: (result: MapSearchResult | null) => void;
  matches: number;
}) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function search(value: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    onResult(null);
    try {
      const response = await fetch('/api/search?view=map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: value }),
      });
      const data = await response.json();
      if (response.ok) onResult(data);
      else setError(data.message ?? 'Search is temporarily unavailable.');
    } catch {
      setError('Search is temporarily unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(query);
  }

  return (
    <div className="map-search">
      <form onSubmit={submit} role="search" aria-label="Search the brain map">
        <label className="visually-hidden" htmlFor="map-query">
          Search memory
        </label>
        <div className="map-search-input">
          <input
            id="map-query"
            type="search"
            value={query}
            placeholder="Search memory"
            onChange={(event) => setQuery(event.target.value)}
            maxLength={maxQueryLength}
            required
            autoComplete="off"
          />
          <button type="submit" disabled={busy}>
            Search
          </button>
        </div>
        {demo && samples.length > 0 && (
          <div className="map-samples" aria-label="Demo queries">
            {samples.map((sample) => (
              <button
                type="button"
                key={sample}
                disabled={busy}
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
      {error && (
        <p role="alert" className="map-error">
          {error}
        </p>
      )}
      <div
        role="status"
        className={busy || result ? 'map-search-status' : 'visually-hidden'}
      >
        {busy
          ? 'Searching the library…'
          : result &&
            (result.noteIds.length
              ? matches +
                ' of ' +
                result.noteIds.length +
                ' matches on the map.'
              : (result.empty_reason ?? 'No matching notes.'))}
      </div>
      {result && (
        <div className="map-proof">
          <TokenProof proof={result.proof} />
          <div className="map-proof-actions">
            {matches < result.noteIds.length && (
              <Link href="/search">Open full search</Link>
            )}
            <button
              type="button"
              onClick={() => {
                onResult(null);
                setQuery('');
              }}
            >
              Clear search
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function MapList({
  brains,
  focus,
  matches,
  onFocus,
  onNote,
}: {
  brains: MapBrain[];
  focus: string | null;
  matches: ReadonlySet<string>;
  onFocus: (id: string | null) => void;
  onNote: (id: string, trigger: HTMLElement) => void;
}) {
  return (
    <section className="map-list" aria-label="Brains and notes">
      <ul className="map-brains">
        {brains.map((brain) => (
          <li key={brain.id}>
            <h2>
              <button
                type="button"
                aria-expanded={focus === brain.id}
                style={{ borderInlineStartColor: brain.color }}
                onClick={() => onFocus(focus === brain.id ? null : brain.id)}
              >
                {brain.name}{' '}
                <span>
                  {brain.points.length}{' '}
                  {brain.points.length === 1 ? 'note' : 'notes'}
                </span>
              </button>
            </h2>
            {focus === brain.id && (
              <ol className="map-notes">
                {brain.points.map(({ note_id }, index) => (
                  <li key={note_id}>
                    <button
                      type="button"
                      onClick={(event) => onNote(note_id, event.currentTarget)}
                    >
                      Note {index + 1}
                      {matches.has(note_id) && <span> · Search match</span>}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoteDialog({
  id,
  title,
  onClose,
}: {
  id: string;
  title: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState<MapNote | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch('/api/map/note', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ noteId: id }),
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) setNote(data);
        else setError(data.message ?? 'The note is temporarily unavailable.');
      } catch {
        if (!controller.signal.aborted)
          setError('The note is temporarily unavailable. Try again.');
      }
    })();
    return () => controller.abort();
  }, [id]);

  return (
    <dialog
      ref={dialog}
      className="map-note"
      aria-labelledby="map-note-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="map-note-title">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close note">
          Close
        </button>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : note ? (
        <>
          <p className="map-note-text">{note.text}</p>
          <NoteEvidence note={note} />
        </>
      ) : (
        <p role="status">Loading note…</p>
      )}
    </dialog>
  );
}

export function BrainMap({
  points,
  samples,
  demo,
}: {
  points: MapPoint[];
  samples: string[];
  demo: boolean;
}) {
  const brains = useMemo(() => groupPoints(points), [points]);
  const [focused, setFocused] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [paused, setPaused] = useState(false);
  const [command, setCommand] = useState<{ action: 'in' | 'out' | 'reset' }>({
    action: 'reset',
  });
  const [search, setSearch] = useState<MapSearchResult | null>(null);
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => matchMedia(motionQuery).matches,
    () => true,
  );
  const matches = useMemo(() => new Set(search?.noteIds), [search]);
  const matchCount = points.filter(({ note_id }) =>
    matches.has(note_id),
  ).length;
  const brain = brains.find(({ id }) => id === focused);
  const selectedBrain =
    selected &&
    brains.find((item) =>
      item.points.some(({ note_id }) => note_id === selected),
    );
  const noteNumber = selectedBrain
    ? selectedBrain.points.findIndex(({ note_id }) => note_id === selected) + 1
    : null;
  const listMode = list || unavailable;
  const resetControl = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  function openNote(id: string, trigger?: HTMLElement) {
    returnFocus.current = trigger ?? resetControl.current;
    setSelected(id);
  }

  function closeNote() {
    setSelected(null);
    requestAnimationFrame(() => {
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
      returnFocus.current = null;
    });
  }

  function reset() {
    setFocused(null);
    setCommand({ action: 'reset' });
  }

  return (
    <div className="map-frame">
      <header className="map-heading">
        <div>
          <h1>Brain map</h1>
          {demo && <span className="map-demo">Synthetic demo</span>}
        </div>
        {points.length > 0 && (
          <button
            type="button"
            disabled={unavailable}
            aria-pressed={listMode}
            onClick={() => setList(!list)}
          >
            List view
          </button>
        )}
      </header>
      <div
        className={
          'map-stage' + (listMode || !points.length ? ' map-stage-list' : '')
        }
      >
        <MapSearch
          demo={demo}
          samples={samples}
          onResult={setSearch}
          result={search}
          matches={matchCount}
        />
        <div className="map-status" role="status">
          {brain ? (
            <>
              <strong>{brain.name}</strong>
              <span>
                {brain.points.length}{' '}
                {brain.points.length === 1 ? 'note' : 'notes'}
              </span>
            </>
          ) : (
            <>
              <span>
                {brains.length}{' '}
                {brains.length === 1 ? 'constellation' : 'constellations'}
              </span>
              <span>
                {points.length}{' '}
                {points.length === 1 ? 'published note' : 'published notes'}
              </span>
            </>
          )}
        </div>
        {unavailable && (
          <p className="map-fallback" role="status">
            3D is unavailable on this device. Explore the list below.
          </p>
        )}
        {!points.length ? (
          <p className="map-empty">No notes have a published layout yet.</p>
        ) : listMode ? (
          <MapList
            brains={brains}
            focus={focused}
            matches={matches}
            onFocus={setFocused}
            onNote={openNote}
          />
        ) : (
          <GalaxyScene
            brains={brains}
            focused={focused}
            matches={matches}
            reduced={reduced}
            paused={paused || selected !== null}
            command={command}
            onFocus={setFocused}
            onNote={openNote}
            onUnavailable={setUnavailable}
          />
        )}
      </div>
      {points.length > 0 && !listMode && (
        <footer className="map-controls" aria-label="Camera controls">
          <div className="map-zoom">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setCommand({ action: 'out' })}
            >
              −
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setCommand({ action: 'in' })}
            >
              +
            </button>
          </div>
          <button ref={resetControl} type="button" onClick={reset}>
            Reset galaxy
          </button>
          <button
            type="button"
            disabled={reduced}
            aria-pressed={paused}
            onClick={() => setPaused(!paused)}
          >
            {reduced
              ? 'Reduced motion'
              : paused
                ? 'Resume rotation'
                : 'Pause rotation'}
          </button>
        </footer>
      )}
      {selected && (
        <NoteDialog
          key={selected}
          id={selected}
          title={
            selectedBrain
              ? selectedBrain.name + ' · Note ' + noteNumber
              : 'Memory note'
          }
          onClose={closeNote}
        />
      )}
    </div>
  );
}
