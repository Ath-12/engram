'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type FormEvent,
} from 'react';
import {
  groupPoints,
  type MapBrain,
  type MapNote,
  type MapPoint,
  type MapSearchResult,
  type MapSource,
} from './map-model';
import { maxQueryLength } from './search-model';
import { NoteEvidence, TokenProof } from './search-results';
import './map.css';

type GalaxyProps = ComponentProps<typeof import('./galaxy-scene').default>;

function UnavailableGalaxy({
  onUnavailable,
}: Pick<GalaxyProps, 'onUnavailable'>) {
  useEffect(() => onUnavailable(true), [onUnavailable]);
  return null;
}

const GalaxyScene = dynamic<GalaxyProps>(
  () =>
    import('./galaxy-scene').catch(() => ({
      default: UnavailableGalaxy,
    })),
  {
    ssr: false,
    loading: () => (
      <p className="map-loading" role="status">
        Loading 3D map…
      </p>
    ),
  },
);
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
  const [samplesOpen, setSamplesOpen] = useState(false);
  const samplesToggle = useRef<HTMLButtonElement>(null);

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
    <div className="map-search map-glass" data-occlusion>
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
          <>
            <button
              ref={samplesToggle}
              type="button"
              className="map-samples-toggle"
              aria-expanded={samplesOpen}
              aria-controls="map-samples"
              onClick={() => setSamplesOpen(!samplesOpen)}
            >
              Try a sample question
            </button>
            <div
              id="map-samples"
              className="map-samples"
              aria-label="Demo queries"
              data-expanded={samplesOpen}
            >
              {samples.map((sample) => (
                <button
                  type="button"
                  key={sample}
                  disabled={busy}
                  onClick={() => {
                    setSamplesOpen(false);
                    if (samplesToggle.current?.getClientRects().length)
                      samplesToggle.current.focus();
                    setQuery(sample);
                    void search(sample);
                  }}
                >
                  {sample}
                </button>
              ))}
            </div>
          </>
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
  source,
  matches,
  onFocus,
  onNote,
  onClose,
  fallback = false,
}: {
  brains: MapBrain[];
  focus: string | null;
  source: string | null;
  matches: ReadonlySet<string>;
  onFocus: (id: string | null, sourceId?: string) => void;
  onNote: (id: string, trigger: HTMLElement) => void;
  onClose?: () => void;
  fallback?: boolean;
}) {
  return (
    <section
      className="map-list map-glass"
      data-occlusion
      aria-label="Brains and notes"
    >
      <header>
        <h2>Explore the library</h2>
        {onClose && (
          <button type="button" onClick={onClose}>
            Close list
          </button>
        )}
      </header>
      {fallback && (
        <p role="status">
          3D is unavailable on this device. Explore the list below.
        </p>
      )}
      <ul className="map-brains">
        {brains.map((brain) => (
          <li key={brain.id}>
            <h3>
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
            </h3>
            {focus === brain.id && (
              <ul className="map-sources">
                {brain.sources.map((file) => (
                  <li key={file.id}>
                    <button
                      type="button"
                      aria-expanded={source === file.id}
                      onClick={() =>
                        onFocus(
                          brain.id,
                          source === file.id ? undefined : file.id,
                        )
                      }
                    >
                      {file.label}
                      {file.notes.length > 0 && (
                        <span>
                          {' '}
                          · {file.notes.length}{' '}
                          {file.notes.length === 1 ? 'note' : 'notes'}
                        </span>
                      )}
                    </button>
                    {source === file.id && (
                      <SourceNotes
                        file={file}
                        matches={matches}
                        onNote={onNote}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function SourceNotes({
  file,
  matches,
  onNote,
}: {
  file: MapSource;
  matches: ReadonlySet<string>;
  onNote: (id: string, trigger: HTMLElement) => void;
}) {
  return (
    <>
      <ol className="map-notes" aria-label="Notes placed here">
        {file.notes.map(({ note_id }, index) => (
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
      {file.additional.length > 0 && (
        <div className="map-related">
          <p>Notes that also cite this source</p>
          <ol className="map-notes">
            {file.additional.map(({ note_id }, index) => (
              <li key={note_id}>
                <button
                  type="button"
                  onClick={(event) => onNote(note_id, event.currentTarget)}
                >
                  Citing note {index + 1}
                  {matches.has(note_id) && <span> · Search match</span>}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

function NoteDialog({
  id,
  title,
  files,
  onClose,
  onJump,
}: {
  id: string;
  title: string;
  files: MapSource[];
  onClose: () => void;
  onJump: (id: string) => void;
}) {
  const { refresh } = useRouter();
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
        else {
          setError(data.message ?? 'The note is temporarily unavailable.');
          if (response.status === 404) refresh();
        }
      } catch {
        if (!controller.signal.aborted)
          setError('The note is temporarily unavailable. Try again.');
      }
    })();
    return () => controller.abort();
  }, [id, refresh]);

  const alternatives = note
    ? files.filter(
        (file) =>
          file.id !== note.primary_source_id &&
          note.source_references.some(({ source_id }) => source_id === file.id),
      )
    : [];

  return (
    <dialog
      ref={dialog}
      className="map-note map-glass"
      data-occlusion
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
          {alternatives.length > 0 && (
            <section className="map-alternatives" aria-label="Also cited in">
              <h3>Also cited in</h3>
              <ul>
                {alternatives.map(({ id: fileId, label }) => (
                  <li key={fileId}>
                    <button type="button" onClick={() => onJump(fileId)}>
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <p role="status">Loading note…</p>
      )}
    </dialog>
  );
}

type NearNotes = { brainId: string; sourceId: string; noteIds: string[] };
const noTitles = new Map<string, string>();

function useSourceTitles(
  near: NearNotes | null,
  focused: string | null,
  source: string | null,
) {
  const [cache, setCache] = useState<{
    key: string;
    labels: Map<string, string>;
  }>();
  const key = focused && source ? focused + ':' + source : '';
  const labels = cache?.key === key ? cache.labels : noTitles;
  const noteIds =
    near?.brainId === focused && near?.sourceId === source
      ? near.noteIds
          .filter((id) => !labels.has(id))
          .slice(0, 32)
          .join(',')
      : '';

  useEffect(() => {
    if (!noteIds || !focused || !source) return;
    const controller = new AbortController();
    const ids = noteIds.split(',');
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/map/source-labels', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brainId: focused,
            sourceId: source,
            noteIds: ids,
          }),
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data: { labels: { noteId: string; label: string }[] } =
          await response.json();
        if (controller.signal.aborted) return;
        setCache((previous) => {
          const next = new Map(
            previous?.key === key ? previous.labels : undefined,
          );
          for (const id of ids) next.set(id, '');
          for (const { noteId, label } of data.labels) next.set(noteId, label);
          return { key, labels: next };
        });
      } catch {
        // Numbered labels remain available even if the request is interrupted.
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [focused, source, key, noteIds]);
  return labels;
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
  const [focusedId, setFocused] = useState<string | null>(null);
  const [sourceId, setSource] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [paused, setPaused] = useState(false);
  const [intro, setIntro] = useState(true);
  const [near, setNear] = useState<NearNotes | null>(null);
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
  const brain = brains.find(({ id }) => id === focusedId);
  const file = brain?.sources.find(({ id }) => id === sourceId);
  const focused = brain?.id ?? null;
  const source = file?.id ?? null;
  const titles = useSourceTitles(near, focused, source);
  const selectedPoint = brain?.points.find(
    ({ note_id }) => note_id === selected,
  );
  const primary = brain?.sources.find(
    ({ id }) => id === selectedPoint?.primary_source_id,
  );
  const noteNumber = primary
    ? primary.notes.findIndex(({ note_id }) => note_id === selected) + 1
    : null;
  const listMode = list || unavailable;
  const listToggle = useRef<HTMLButtonElement>(null);
  const crumb = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  function focus(id: string | null, sourceId?: string) {
    setIntro(false);
    setNear(null);
    setFocused(id);
    setSource(sourceId ?? null);
  }

  function openNote(id: string, trigger?: HTMLElement) {
    returnFocus.current = trigger ?? crumb.current;
    setSelected(id);
  }

  function closeNote() {
    const returnTo = returnFocus.current;
    returnFocus.current = null;
    setSelected(null);
    requestAnimationFrame(() => {
      if (returnTo?.isConnected && !returnTo.hidden) returnTo.focus();
      else crumb.current?.focus();
    });
  }

  function jumpToCitation(id: string) {
    setSelected(null);
    returnFocus.current = null;
    if (brain) focus(brain.id, id);
    requestAnimationFrame(() => crumb.current?.focus());
  }

  function consumeIntro() {
    setIntro(false);
  }

  return (
    <div className="map-frame">
      {points.length > 0 && !unavailable && (
        <GalaxyScene
          brains={brains}
          focused={focused}
          source={source}
          selected={selected}
          matches={matches}
          reduced={reduced}
          paused={paused || selected !== null || listMode}
          showIntro={intro}
          titles={titles}
          command={command}
          onFocus={focus}
          onNote={openNote}
          onNear={(brainId, sourceId, noteIds) =>
            setNear({ brainId, sourceId, noteIds })
          }
          onIntro={consumeIntro}
          onUnavailable={setUnavailable}
        />
      )}
      <header className="map-heading map-glass" data-occlusion>
        <div className="map-brand">
          <span>Engram</span>
          <h1>Brain map</h1>
          {demo && (
            <span className="map-demo">
              Synthetic demo · Read-only sample library
            </span>
          )}
        </div>
        <nav aria-label="Dashboard navigation">
          <Link href="/search">Search dashboard</Link>
          {points.length > 0 && !unavailable && (
            <button
              ref={listToggle}
              type="button"
              aria-pressed={listMode}
              onClick={() => {
                consumeIntro();
                setList(!list);
              }}
            >
              List view
            </button>
          )}
        </nav>
      </header>
      <MapSearch
        demo={demo}
        samples={samples}
        onResult={setSearch}
        result={search}
        matches={matchCount}
      />
      <div className="map-context map-glass" data-occlusion>
        <nav
          ref={crumb}
          tabIndex={-1}
          className="map-breadcrumb"
          aria-label="Map breadcrumb"
        >
          <button
            type="button"
            aria-current={!brain ? 'location' : undefined}
            onClick={() => {
              focus(null);
              setCommand({ action: 'reset' });
            }}
          >
            Galaxy
          </button>
          {brain && (
            <>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                aria-current={!file ? 'location' : undefined}
                onClick={() => focus(brain.id)}
              >
                {brain.name}
              </button>
            </>
          )}
          {brain && file && (
            <>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                aria-current="location"
                onClick={() => focus(brain.id, file.id)}
              >
                {file.label}
              </button>
            </>
          )}
        </nav>
        <div className="map-status" role="status">
          {file ? (
            <span>
              {file.notes.length}{' '}
              {file.notes.length === 1
                ? 'note placed here'
                : 'notes placed here'}
            </span>
          ) : brain ? (
            <span>
              {brain.sources.length}{' '}
              {brain.sources.length === 1 ? 'source' : 'sources'} ·{' '}
              {brain.points.length}{' '}
              {brain.points.length === 1 ? 'note' : 'notes'}
            </span>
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
      </div>
      {!points.length && (
        <p className="map-empty" role="status">
          No notes have a published layout yet.
        </p>
      )}
      {listMode && (
        <MapList
          brains={brains}
          focus={focused}
          source={source}
          matches={matches}
          onFocus={focus}
          onNote={openNote}
          fallback={unavailable}
          onClose={
            unavailable
              ? undefined
              : () => {
                  setList(false);
                  listToggle.current?.focus();
                }
          }
        />
      )}
      {!listMode && file && file.notes.length === 0 && (
        <section
          className="map-list map-glass"
          data-occlusion
          aria-label="Citing notes"
        >
          <header>
            <h2>{file.label}</h2>
          </header>
          <SourceNotes file={file} matches={matches} onNote={openNote} />
        </section>
      )}
      {points.length > 0 && !listMode && (
        <footer
          className="map-controls map-glass"
          aria-label="Camera controls"
          data-occlusion
        >
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => {
              consumeIntro();
              setCommand({ action: 'out' });
            }}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => {
              consumeIntro();
              setCommand({ action: 'in' });
            }}
          >
            +
          </button>
          <button
            type="button"
            onClick={() => {
              focus(null);
              setCommand({ action: 'reset' });
            }}
          >
            Reset galaxy
          </button>
          <button
            type="button"
            disabled={reduced}
            aria-pressed={paused}
            onClick={() => {
              consumeIntro();
              setPaused(!paused);
            }}
          >
            {reduced
              ? 'Reduced motion'
              : paused
                ? 'Resume motion'
                : 'Pause motion'}
          </button>
        </footer>
      )}
      {selected && (
        <NoteDialog
          key={selected}
          id={selected}
          files={brain?.sources ?? []}
          title={
            primary ? primary.label + ' · Note ' + noteNumber : 'Memory note'
          }
          onClose={closeNote}
          onJump={jumpToCitation}
        />
      )}
    </div>
  );
}
