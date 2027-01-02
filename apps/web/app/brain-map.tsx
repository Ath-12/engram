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
import type { GalaxyBrain } from '@engram/core';
import {
  groupCount,
  groupPoints,
  notePlace,
  fileMatches,
  type LibraryFile,
  mapMatches,
  type MapBrain,
  type MapNote,
  type MapPoint,
  type MapSearchResult,
  type MapSource,
} from './map-model';
import { maxQueryLength } from './search-model';
import { NoteEvidence, TokenSavings } from './search-results';
import { FileInspector, FileInfo } from './file-inspector';
import { BrainExamples } from './brain-examples';
import { displayPoints, type TopicLink } from './galaxy-layout';
import { layoutMainBrains } from './main-brain-layout';
import { MapHistory, type MapView } from './map-history';
import './map.css';
import { DemoGuide } from './demo-guide';
const noMatches = new Set<string>();
function usePreference(key: string, fallback = false) {
  const [value, setValue] = useState<boolean>();
  const saved = useSyncExternalStore(
    subscribePreferences,
    () => {
      try {
        const item = localStorage.getItem(key);
        return item === null ? fallback : item === 'true';
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  return [
    value ?? saved,
    (next: boolean) => {
      setValue(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        /* Session only. */
      }
    },
  ] as const;
}
function subscribePreferences(notify: () => void) {
  window.addEventListener('storage', notify);
  return () => window.removeEventListener('storage', notify);
}

const noLinks: TopicLink[] = [];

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
const mobileQuery = '(max-width: 850px)';
function subscribeMobile(notify: () => void) {
  const media = matchMedia(mobileQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}
const motionQuery = '(prefers-reduced-motion: reduce)';

function subscribeMotion(notify: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

function MapSearch({
  samples,
  onResult,
  query,
  setQuery,
}: {
  samples: string[];
  onResult: (r: MapSearchResult | null) => void;
  query: string;
  setQuery: (v: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  async function search(value: string) {
    if (busy || !value.trim()) return;
    setQuery(value);
    setBusy(true);
    setError('');
    setOpen(false);
    onResult(null);
    try {
      const response = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: value }),
      });
      const data = await response.json();
      if (response.ok) onResult(data);
      else setError(data.message ?? 'Search is temporarily unavailable.');
    } catch {
      setError('Search is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void search(query);
  }
  return (
    <div className="map-search" data-occlusion>
      <form role="search" aria-label="Search the brain map" onSubmit={submit}>
        <div className="map-search-input">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="10" cy="10" r="6.5" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            type="search"
            aria-label="Search memory"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              samples.length
                ? 'Search the sample library'
                : 'Search your memory'
            }
            maxLength={maxQueryLength}
            autoComplete="off"
            required
          />
          <button type="submit" disabled={busy}>
            {busy ? 'Searching…' : 'Search'}
          </button>
        </div>
        {samples.length > 0 && (
          <>
            <button
              ref={toggle}
              type="button"
              className="map-samples-toggle"
              aria-expanded={open}
              aria-controls="map-samples"
              onClick={() => setOpen(!open)}
            >
              Try a sample question
            </button>
            <div className="map-samples" id="map-samples" data-expanded={open}>
              {samples.map((sample) => (
                <button
                  type="button"
                  key={sample}
                  disabled={busy}
                  onClick={() => {
                    if (toggle.current?.getClientRects().length)
                      toggle.current.focus();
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
        <p className="map-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function MapList({
  files = [],
  onFile,
  activeFile,
  brains,
  focus,
  source,
  matches,
  onFocus,
  onNote,
  onClose,
  fallback = false,
  main = false,
}: {
  /** The brains are the person's own, and their sources are groups. */
  main?: boolean;
  files?: LibraryFile[];
  onFile?: (id: string) => void;
  activeFile?: string;
  brains: MapBrain[];
  focus: string | null;
  source: string | null;
  matches: ReadonlySet<string>;
  onFocus: (id: string | null, sourceId?: string) => void;
  onNote: (id: string, trigger: HTMLElement) => void;
  onClose?: () => void;
  fallback?: boolean;
}) {
  const [tab, setTab] = useState<'Brains' | 'Files'>('Brains');
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const visible = brains.filter((brain) =>
    brain.name.toLowerCase().includes(needle),
  );
  const visibleFiles = files.filter((file) =>
    file.label.toLowerCase().includes(needle),
  );
  return (
    <section
      id="map-library"
      className="map-list map-glass"
      data-occlusion
      aria-label="Brains and notes"
    >
      <header>
        <h2>Library</h2>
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

      <div className="library-tabs" role="group" aria-label="Browse by">
        {(['Brains', 'Files'] as const).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={tab === name}
            onClick={() => {
              setTab(name);
              setFilter('');
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <input
        className="filter"
        type="text"
        value={filter}
        aria-label={'Filter ' + tab.toLowerCase()}
        placeholder={'Filter ' + tab.toLowerCase()}
        onChange={(e) => setFilter(e.target.value)}
      />
      {tab === 'Files' ? (
        <ul className="map-brains">
          {!visibleFiles.length && <li>No matching files.</li>}
          {visibleFiles.map((file) => (
            <li key={file.id}>
              <button
                type="button"
                aria-pressed={file.id === activeFile}
                onClick={() => onFile?.(file.id)}
              >
                {file.label}
                <FileInfo file={file} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          {!visible.length && <p>No matching brains.</p>}
          <ul className="map-brains">
            {visible.map((brain) => (
              <li key={brain.id}>
                <h3>
                  <button
                    type="button"
                    aria-expanded={focus === brain.id}
                    disabled={!brain.points.length}
                    style={{ borderInlineStartColor: brain.color }}
                    onClick={() =>
                      onFocus(focus === brain.id ? null : brain.id)
                    }
                  >
                    {brain.name}{' '}
                    {brain.unsorted && (
                      <small>
                        {main
                          ? 'These notes have no main brain yet.'
                          : 'These notes don’t fit a brain yet.'}
                      </small>
                    )}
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
                          <NoteCount
                            count={main ? groupCount(file) : file.notes.length}
                          />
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
        </>
      )}
    </section>
  );
}

function NoteCount({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span>
      {' '}
      · {count} {count === 1 ? 'note' : 'notes'}
    </span>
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
  groups,
  onClose,
  onJump,
}: {
  id: string;
  title: string;
  files: MapSource[];
  /** The other groups of the note, when there are main brains. */
  groups?: { id: string; label: string }[];
  onClose: () => void;
  onJump: (id: string) => void;
}) {
  const { refresh } = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState<MapNote | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.show();
    element?.querySelector('button')?.focus();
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
    ? (groups ??
      files.filter(
        (file) =>
          file.id !== note.primary_source_id &&
          note.source_references.some(({ source_id }) => source_id === file.id),
      ))
    : [];

  return (
    <dialog
      ref={dialog}
      className="map-note map-glass"
      data-occlusion
      aria-labelledby="map-note-title"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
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
  main: boolean,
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
          body: JSON.stringify(
            main
              ? { noteIds: ids }
              : { brainId: focused, sourceId: source, noteIds: ids },
          ),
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
  }, [focused, source, key, noteIds, main]);
  return labels;
}

/**
 * With main brains, Back closes the innermost level before it leaves the page.
 * Without them the browser history stays as it was.
 */
function useMapHistory(
  enabled: boolean,
  { brain, group, note }: MapView,
  onView: (view: MapView) => void,
) {
  const tab = useRef<MapHistory | null>(null);
  const latest = useRef(onView);
  const [restored, setRestored] = useState(0);
  useEffect(() => {
    latest.current = onView;
  });
  useEffect(() => {
    if (!enabled) return;
    if (!tab.current) {
      tab.current = new MapHistory(window.history, (view) =>
        latest.current(view),
      );
      const saved = tab.current.saved();
      if (saved) {
        latest.current(saved);
        // What was open may be gone, so compare again after the update.
        setRestored((n) => n + 1);
        return;
      }
    }
    tab.current.show({ brain, group, note });
  }, [enabled, brain, group, note, restored]);
  useEffect(() => {
    if (!enabled) return;
    const popped = (event: PopStateEvent) => tab.current?.popped(event.state);
    window.addEventListener('popstate', popped);
    return () => window.removeEventListener('popstate', popped);
  }, [enabled]);
}

export function BrainMap({
  initialBrain,
  links = noLinks,
  files = [],
  main,
  points: published,
  samples,
  demo,
}: {
  files?: LibraryFile[];
  initialBrain?: string;
  links?: TopicLink[];
  /** The person's own brains. They replace the brains of the dream. */
  main?: GalaxyBrain[];
  points: MapPoint[];
  samples: string[];
  demo: boolean;
}) {
  const brains = useMemo(
    () =>
      main ? layoutMainBrains(main) : groupPoints(displayPoints(published)),
    [main, published],
  );
  const points = useMemo(
    () => (main ? brains.flatMap((brain) => brain.points) : published),
    [main, brains, published],
  );
  // An empty main brain is in the list but takes no space in the galaxy.
  const drawn = useMemo(
    () => brains.filter((brain) => brain.points.length),
    [brains],
  );
  const [oldLink, setOldLink] = useState(
    !!main && !!initialBrain && !brains.some(({ id }) => id === initialBrain),
  );
  const [hover, setHover] = useState<string | null>(null);
  const [hiddenNames, hideNames] = usePreference('engram.galaxy.hideNames');
  const [collapsed, collapse] = usePreference('engram.galaxy.hideLibrary');
  const [list, setList] = usePreference('engram.galaxy.mobileLibrary');
  const [arriving, setArriving] = useState(!!initialBrain);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const fullButton = useRef<HTMLButtonElement>(null);
  const preview =
    !hiddenNames && !full && brains.find((brain) => brain.id === hover);
  const [focusedId, setFocused] = useState<string | null>(initialBrain ?? null);
  const [sourceId, setSource] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [paused, setPaused] = useState(false);
  const [intro, setIntro] = useState(true);
  const [near, setNear] = useState<NearNotes | null>(null);
  const [command, setCommand] = useState<{ action: 'in' | 'out' | 'reset' }>({
    action: 'reset',
  });
  const [fileId, setFileId] = useState<string>();
  const activeFile = files.find((f) => f.id === fileId);
  const [search, setSearch] = useState<MapSearchResult | null>(null);
  const [allowMotion, setAllowMotion] = useState(false);
  const systemReduced = useSyncExternalStore(
    subscribeMotion,
    () => matchMedia(motionQuery).matches,
    () => true,
  );
  const reduced = systemReduced && !allowMotion;
  const matches = useMemo(
    () =>
      activeFile
        ? fileMatches(points, activeFile.id)
        : mapMatches(points, search?.notes.map((note) => note.id) ?? []),
    [points, search, activeFile],
  );
  const matchCount = matches.size;
  const brain = drawn.find(({ id }) => id === focusedId);
  const file = brain?.sources.find(({ id }) => id === sourceId);
  const focused = brain?.id ?? null;
  const source = file?.id ?? null;
  const titles = useSourceTitles(near, focused, source, !!main);
  const selectedPoint = brain?.points.find(
    ({ note_id }) => note_id === selected,
  );
  const primary = brain?.sources.find(
    ({ id }) => id === selectedPoint?.primary_source_id,
  );
  const noteNumber = primary
    ? primary.notes.findIndex(({ note_id }) => note_id === selected) + 1
    : null;
  const mobile = useSyncExternalStore(
    subscribeMobile,
    () => matchMedia(mobileQuery).matches,
    () => false,
  );
  const listMode = list && mobile && !arriving;
  function toggleLibrary() {
    if (matchMedia('(max-width: 850px)').matches) {
      setArriving(false);
      setList(!listMode);
    } else collapse(!collapsed);
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (full) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setFull(false);
          fullButton.current?.focus();
        }
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.key === '.' &&
        !event.repeat
      ) {
        event.preventDefault();
        toggleLibrary();
      }
    }
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  });
  useEffect(() => {
    if (!full) return;
    let timer: ReturnType<typeof setTimeout>;
    function wake() {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 3000);
    }
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [full]);
  const listToggle = useRef<HTMLButtonElement>(null);
  const crumb = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  function focus(id: string | null, sourceId?: string) {
    setIntro(false);
    setOldLink(false);
    setHover(null);
    setSelected(null);
    setSearch(null);
    setFileId(undefined);
    setNear(null);
    setFocused(id);
    setSource(sourceId ?? null);
  }

  function openNote(id: string, trigger?: HTMLElement) {
    returnFocus.current = trigger ?? crumb.current;
    setSelected(id);
    setList(false);
  }

  function closeNote() {
    setSelected(null);
    if (search) setFocused(null);
    leaveNote();
  }

  function leaveNote() {
    const returnTo = returnFocus.current;
    returnFocus.current = null;
    requestAnimationFrame(() => {
      if (returnTo?.isConnected && returnTo.getClientRects().length)
        returnTo.focus();
      else crumb.current?.focus();
    });
  }

  function jumpToCitation(id: string) {
    setSelected(null);
    returnFocus.current = null;
    if (brain) focus(brain.id, id);
    requestAnimationFrame(() => crumb.current?.focus());
  }

  useMapHistory(
    !!main,
    {
      brain: focused ?? undefined,
      group: source ?? undefined,
      note: selectedPoint?.note_id,
    },
    (view) => {
      const fromSearch = !view.brain || (!view.group && view.note);
      // Going back to the galaxy keeps the results of a search.
      if (fromSearch) {
        setHover(null);
        setNear(null);
        setFocused(view.brain ?? null);
        setSource(null);
      } else focus(view.brain!, view.group);
      setSelected(view.note ?? null);
      if (selected && !view.note) leaveNote();
    },
  );

  function consumeIntro() {
    setIntro(false);
  }

  function showResults(result: MapSearchResult | null) {
    focus(null);
    setList(false);
    setSearch(result);
  }
  const details = !!(search || brain || selected || activeFile || oldLink);
  return (
    <div
      className="map-frame"
      data-full={full}
      data-idle={idle}
      data-collapsed={collapsed}
      data-list={listMode}
      data-details={details}
    >
      {points.length > 0 && !unavailable && (
        <GalaxyScene
          key={attempt}
          hideNames={hiddenNames || full}
          full={full}
          links={links}
          onHover={setHover}
          main={!!main}
          brains={drawn}
          focused={full ? null : focused}
          source={full ? null : source}
          selected={full ? null : selected}
          matches={full ? noMatches : matches}
          reduced={reduced}
          paused={!full && (paused || selected !== null || listMode)}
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

      <header className="map-heading" data-occlusion>
        <div className="map-brand">
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <ellipse
              cx="18"
              cy="18"
              rx="16"
              ry="7"
              transform="rotate(-35 18 18)"
            />
            <ellipse
              cx="18"
              cy="18"
              rx="16"
              ry="7"
              transform="rotate(35 18 18)"
            />
            <circle cx="18" cy="18" r="3" />
          </svg>
          Engram<h1 className="visually-hidden">Brain map</h1>
        </div>
        <nav aria-label="Dashboard navigation">
          <Link href="/how-it-works">How it works</Link>
          <Link href="/search" aria-label="Search dashboard">
            Search
          </Link>
          {(points.length > 0 || files.length > 0) && (
            <button
              ref={listToggle}
              className="list-toggle"
              type="button"
              aria-pressed={listMode}
              aria-controls="map-library"
              onClick={() => {
                consumeIntro();
                toggleLibrary();
              }}
            >
              List view
            </button>
          )}
        </nav>
      </header>
      {demo && samples.length > 0 && (
        <DemoGuide
          files={files}
          query={samples[0]}
          reduced={reduced}
          onExplore={(result) => {
            setQuery(samples[0]);
            showResults(result);
          }}
        />
      )}
      <MapSearch
        samples={demo ? samples : []}
        onResult={showResults}
        query={query}
        setQuery={setQuery}
      />
      <div className="map-context map-glass" data-occlusion>
        <button
          type="button"
          className="library-toggle"
          aria-expanded={!collapsed}
          aria-controls="map-library"
          aria-keyshortcuts="Control+. Meta+."
          title="Ctrl + . or ⌘ + ."
          onClick={toggleLibrary}
        >
          {collapsed ? 'Show Library' : 'Hide Library'}
        </button>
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
              showResults(null);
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
              {main ? groupCount(file) : file.notes.length}{' '}
              {(main ? groupCount(file) : file.notes.length) === 1
                ? 'note'
                : 'notes'}
              {!main && ' placed here'}
            </span>
          ) : brain ? (
            <span>
              {brain.sources.length} {main ? 'group' : 'source'}
              {brain.sources.length !== 1 && 's'} · {brain.points.length}{' '}
              {brain.points.length === 1 ? 'note' : 'notes'}
            </span>
          ) : (
            <>
              <span>
                {main ? main.filter((b) => !b.unsorted).length : brains.length}{' '}
                {main ? 'main brain' : 'constellation'}
                {(main
                  ? main.filter((b) => !b.unsorted).length
                  : brains.length) !== 1 && 's'}
              </span>
              <span>
                {points.length} {main ? 'note' : 'published note'}
                {points.length !== 1 && 's'}
              </span>
            </>
          )}
        </div>
      </div>
      {unavailable && (
        <section className="map-unavailable" role="status">
          <h2>
            Your browser&apos;s 3D graphics are off. Your memories are still
            here.
          </h2>
          <p>Try restarting your browser if this keeps happening.</p>
          <button
            type="button"
            onClick={() => {
              setHover(null);
              retry((n) => n + 1);
              setUnavailable(false);
            }}
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => {
              setFull(false);
              if (mobile) {
                setArriving(false);
                setList(true);
              } else collapse(false);
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLInputElement>('#map-library .filter')
                  ?.focus(),
              );
            }}
          >
            Browse the list
          </button>
        </section>
      )}
      {!points.length && (
        <p className="map-empty" role="status">
          No notes have a published layout yet.
        </p>
      )}
      {(points.length > 0 || files.length > 0 || unavailable) && (
        <MapList
          main={!!main}
          files={files}
          activeFile={activeFile?.id}
          onFile={(id) => {
            focus(null);
            setList(false);
            setFileId(id);
          }}
          brains={brains}
          focus={focused}
          source={source}
          matches={matches}
          onFocus={focus}
          onNote={openNote}
          fallback={unavailable}
          onClose={() => {
            setList(false);
            listToggle.current?.focus();
          }}
        />
      )}

      {!selected && (
        <aside
          className="map-inspector map-glass"
          aria-label="Details"
          data-occlusion
        >
          {activeFile && (
            <FileInspector
              key={activeFile.id}
              file={activeFile}
              brains={brains}
              onBrain={focus}
              onClose={() => focus(null)}
            />
          )}
          {search && (
            <div className="map-proof">
              <button
                className="clear"
                type="button"
                onClick={() => {
                  showResults(null);
                  setQuery('');
                }}
              >
                Clear search
              </button>
              <h2>Search results</h2>
              <p role="status">
                {matchCount} of {search.notes.length}{' '}
                {search.notes.length === 1 ? 'match' : 'matches'} on the map.
              </p>
              <TokenSavings proof={search.proof} />
              {!search.notes.length && (
                <p>{search.empty_reason ?? 'No matching notes.'}</p>
              )}
              {search.notes.map((note) => (
                <article key={note.id}>
                  <small>{notePlace(note)}</small>
                  {matches.has(note.id) ? (
                    <button
                      className="note-preview"
                      type="button"
                      onClick={(e) => {
                        setFocused(
                          points.find((point) => point.note_id === note.id)!
                            .brain_id,
                        );
                        setSource(null);
                        openNote(note.id, e.currentTarget);
                      }}
                    >
                      {note.text}
                    </button>
                  ) : (
                    <p>{note.text}</p>
                  )}
                  <NoteEvidence note={note} />
                </article>
              ))}
            </div>
          )}
          {!search && brain && (
            <>
              <small>
                {file
                  ? main
                    ? 'Group'
                    : 'File'
                  : main
                    ? 'Main brain'
                    : 'Brain'}
              </small>
              <h2>{file?.label ?? brain.name}</h2>
              {file ? (
                <SourceNotes file={file} matches={matches} onNote={openNote} />
              ) : (
                <>
                  <p>
                    {brain.points.length} notes across {brain.sources.length}{' '}
                    {main ? 'groups' : 'files'}
                  </p>
                  {brain.unsorted && (
                    <p>
                      {main
                        ? 'These notes have no main brain yet.'
                        : 'These notes don’t fit a brain yet.'}
                    </p>
                  )}
                  <BrainExamples key={brain.id} id={brain.id} />
                  <h3>{main ? 'Files and projects' : 'Files'}</h3>
                  {brain.sources.map((item) => (
                    <button
                      type="button"
                      className="file-link"
                      key={item.id}
                      onClick={() => focus(brain.id, item.id)}
                    >
                      {item.label}
                      {main && <NoteCount count={groupCount(item)} />}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
          {!activeFile && !search && !brain && preview && (
            <>
              <small>Brain preview</small>
              <h2>{preview.name}</h2>
              {preview.unsorted && <p>These notes don’t fit a brain yet.</p>}
              <BrainExamples key={preview.id} id={preview.id} />
            </>
          )}
          {!activeFile && !search && !brain && !preview && (
            <>
              <small>{demo ? 'Sample library' : 'Overview'}</small>
              <h2>Your galaxy</h2>
              {oldLink && (
                <p role="status">
                  That link opened a brain from a dream. The galaxy now shows
                  your main brains.
                </p>
              )}
              <p>
                Each star is a note.{' '}
                {main
                  ? 'Each large cluster is one of your main brains.'
                  : 'Related notes form a brain.'}
              </p>
              <ul className="map-key" aria-label="Map colours">
                <li>Memory notes</li>
                <li>Selected, matching or new in the last 24 hours</li>
              </ul>
              <p>
                Choose a brain to explore its{' '}
                {main ? 'files and projects' : 'files'}, then open a note to see
                its source.
              </p>
              {demo && (
                <p className="map-demo">
                  Synthetic demo · Read-only sample library
                </p>
              )}
            </>
          )}
        </aside>
      )}
      {points.length > 0 && (!unavailable || full) && (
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
              showResults(null);
              setCommand({ action: 'reset' });
            }}
          >
            Reset galaxy
          </button>
          <button
            type="button"
            className="motion-control"
            data-still={paused || reduced}
            onClick={() => {
              consumeIntro();
              if (reduced) {
                setAllowMotion(true);
                setPaused(false);
              } else setPaused(!paused);
            }}
          >
            {reduced
              ? 'Enable motion'
              : paused
                ? 'Resume motion'
                : 'Pause motion'}
          </button>
          <button
            type="button"
            onClick={() => {
              setHover(null);
              hideNames(!hiddenNames);
            }}
          >
            {hiddenNames ? 'Show names' : 'Hide names'}
          </button>
          <button
            type="button"
            ref={fullButton}
            className="full-control"
            onClick={() => {
              setHover(null);
              setIdle(false);
              setFull(!full);
            }}
          >
            {full ? 'Exit full view' : 'Full view'}
          </button>
          {systemReduced && (
            <small className="motion-setting">
              {reduced
                ? 'System setting reduces motion'
                : 'System motion setting overridden'}
            </small>
          )}
        </footer>
      )}
      {selected && (
        <NoteDialog
          key={selected}
          id={selected}
          files={brain?.sources ?? []}
          groups={
            main &&
            selectedPoint?.sources.filter(
              ({ id }) => id !== selectedPoint.primary_source_id,
            )
          }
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
