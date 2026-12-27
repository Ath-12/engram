'use client';
import { brainTitle } from './map-model';
import { useEffect, useRef, useState } from 'react';
import type { FileNote, LibraryFile, MapSearchResult } from './map-model';
import { NoteEvidence } from './search-results';
import './demo-guide.css';

const visited = 'engram.galaxy.intro.v2';
const steps = [
  [
    'Add your files',
    'Choose the notes, transcripts and documents you want to share.',
  ],
  [
    'Keep the source',
    'Engram writes short notes. Each one points back to the passage it came from.',
  ],
  [
    'Discover brains',
    'Related notes form brains. Each coloured cluster is a topic you can explore.',
  ],
  [
    'Hit your limit in one AI? Continue in another.',
    'Skip the copy-paste summary. Before you hit the limit, ask the first AI to save a handoff. The second AI asks Engram for just the notes it needs to continue. Both apps need the same Engram library connected. Chats aren’t saved automatically.',
  ],
];
type Tour = {
  file: LibraryFile;
  notes: FileNote[];
  answer: MapSearchResult['notes'][number];
  result: MapSearchResult;
};
export function chooseExample(result: MapSearchResult, files: LibraryFile[]) {
  for (const answer of result.notes) {
    for (const ref of answer.source_references) {
      const file = files.find((item) => item.id === ref.source_id);
      if (file) return { answer, file };
    }
  }
  return null;
}

function Illustration({ step }: { step: number }) {
  return (
    <svg className="guide-art" viewBox="0 0 360 144" aria-hidden="true">
      <ellipse
        cx="180"
        cy="72"
        rx="158"
        ry="48"
        transform="rotate(-9 180 72)"
        stroke="#86abda44"
        strokeDasharray="3 6"
        fill="none"
      />
      {Array.from({ length: 32 }, (_, i) => (
        <circle
          key={i}
          cx={10 + ((i * 47) % 340)}
          cy={8 + ((i * 73) % 128)}
          r={i % 3 === 0 ? 1.5 : 0.8}
          fill="#a2c9fc88"
        />
      ))}
      {step < 2 ? (
        <g className="guide-rise">
          {[-1, 0, 1].map((i) => (
            <g
              key={i}
              transform={
                'translate(' +
                (150 + i * (step ? 83 : 47)) +
                ' ' +
                (26 + Math.abs(i) * 9) +
                ') rotate(' +
                i * 10 +
                ' 30 40)'
              }
            >
              <rect
                width="60"
                height="80"
                rx="7"
                stroke={i ? '#80aaff' : '#7ce2cb'}
                fill="#112644"
                strokeWidth="1.5"
              />
              <path
                d="M12 20h23 M12 32h36 M12 42h33 M12 52h27"
                stroke="#b9cfed"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {step === 1 && (
                <path
                  d="M12 67h15"
                  stroke="#7ce2cb"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              )}
            </g>
          ))}
        </g>
      ) : (
        <>
          {['#7ce2cb', '#ab8aff', '#ffc98d'].map((color, i) => (
            <g
              key={color}
              transform={
                'translate(' + (90 + i * 90) + ' ' + (i === 1 ? 50 : 85) + ')'
              }
              opacity={step === 3 && i !== 1 ? 0.23 : 1}
            >
              <g className="guide-orbit">
                {Array.from({ length: 20 }, (_, j) => (
                  <circle
                    key={j}
                    cx={Math.cos(j * 2.4) * Math.sqrt(j) * 8}
                    cy={Math.sin(j * 2.4) * Math.sqrt(j) * 8}
                    r={j ? 2 : 6}
                    fill={color}
                  />
                ))}
              </g>
            </g>
          ))}
          {step === 3 && (
            <g className="guide-rise">
              <rect
                x="119"
                y="90"
                width="122"
                height="37"
                rx="12"
                stroke="#7ce2cb"
                fill="#0d2232"
              />
              <path
                d="m132 107 5 5 9-11 M155 103h66 M155 113h42"
                fill="none"
                stroke="#7ce2cb"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>
          )}
        </>
      )}
    </svg>
  );
}

export function DemoGuide({
  query,
  files,
  reduced,
  onExplore,
}: {
  query: string;
  files: LibraryFile[];
  reduced: boolean;
  onExplore: (result: MapSearchResult) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tour, setTour] = useState<Tour>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const element = ref.current!;
    let seen = false;
    try {
      seen = localStorage.getItem(visited) === 'yes';
    } catch {
      /* Storage is optional. */
    }
    if (!seen) {
      element.showModal();
      const start = setTimeout(() => setPlaying(true), 0);
      return () => {
        clearTimeout(start);
        element.close();
        request.current?.abort();
      };
    }
    return () => request.current?.abort();
  }, []);
  useEffect(() => {
    if (!playing || reduced || step >= 3 || tour || busy) return;
    const timer = setTimeout(() => setStep(step + 1), 4200);
    return () => clearTimeout(timer);
  }, [playing, reduced, step, tour, busy]);
  function close() {
    request.current?.abort();
    setBusy(false);
    setPlaying(false);
    ref.current?.close();
    try {
      localStorage.setItem(visited, 'yes');
    } catch {
      /* The dialog still closes. */
    }
  }
  async function startTour() {
    setBusy(true);
    setPlaying(false);
    setError(false);
    const controller = new AbortController();
    request.current = controller;
    async function post(path: string, body: object) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      return response.json();
    }
    try {
      const result: MapSearchResult = await post('/api/search', { query });
      const example = chooseExample(result, files);
      if (!example) throw new Error();
      const { notes }: { notes: FileNote[] } = await post('/api/map/file', {
        fileId: example.file.id,
      });
      if (!notes.some((note) => note.id === example.answer.id))
        throw new Error();
      if (!controller.signal.aborted) {
        setTour({ ...example, notes, result });
        setStep(0);
      }
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const last = tour ? 4 : 3;
  return (
    <>
      <button
        type="button"
        className="replay-guide"
        onClick={() => {
          setTour(undefined);
          setStep(0);
          setError(false);
          setPlaying(true);
          ref.current?.showModal();
        }}
      >
        Replay intro
      </button>
      <dialog
        className="demo-guide"
        ref={ref}
        aria-labelledby="guide-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <header>
          <strong>{tour ? 'Guided tour' : 'Welcome to Engram'}</strong>
          <button type="button" onClick={close}>
            {tour ? 'Exit tour' : 'Skip intro'}
          </button>
        </header>
        <div className="guide-progress" aria-hidden="true">
          {Array.from({ length: last + 1 }, (_, i) => (
            <i key={i} data-active={i <= step} />
          ))}
        </div>
        <div className="guide-body" aria-live="polite">
          {!tour ? (
            <>
              <h2 id="guide-title">
                Engram is one shared memory for all your AI tools.
              </h2>
              <Illustration key={step} step={step} />
              <h3>{steps[step][0]}</h3>
              <p>{steps[step][1]}</p>
            </>
          ) : (
            <>
              <h2 id="guide-title">
                {
                  [
                    'Start with one file',
                    'Read its short notes',
                    'Find their brain',
                    'Ask a question',
                    'Check the answer',
                  ][step]
                }
              </h2>
              {step === 0 && (
                <>
                  <Illustration step={0} />
                  <h3>{tour.file.label}</h3>
                  <p>
                    This file contributed {tour.notes.length}{' '}
                    {tour.notes.length === 1 ? 'note' : 'notes'} to the sample
                    library.
                  </p>
                </>
              )}
              {step === 1 && (
                <>
                  <p>From {tour.file.label}</p>
                  <ul className="examples">
                    {[
                      tour.answer,
                      ...tour.notes.filter((n) => n.id !== tour.answer.id),
                    ]
                      .slice(0, 3)
                      .map((n) => (
                        <li key={n.id}>{n.text}</li>
                      ))}
                  </ul>
                </>
              )}
              {step === 2 && (
                <>
                  <Illustration step={2} />
                  <h3>{brainTitle(tour.answer.brain_name)}</h3>
                  <p>
                    The first note belongs to this brain alongside other notes
                    about the same topic.
                  </p>
                </>
              )}
              {step === 3 && (
                <>
                  <Illustration step={3} />
                  <h3>{query}</h3>
                  <p>
                    A connected tool can ask this question using the same
                    memory.
                  </p>
                </>
              )}
              {step === 4 && (
                <>
                  <p>{query}</p>
                  <blockquote>{tour.answer.text}</blockquote>
                  <NoteEvidence note={tour.answer} />
                </>
              )}
            </>
          )}
        </div>
        <p className="guide-caption">
          This demo is a small sample with made-up data. A real library can hold
          thousands of notes.
        </p>
        {error && (
          <p role="alert">
            This example could not load. Try again or explore the map.
          </p>
        )}
        <footer>
          {step > 0 && (
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStep(step - 1);
              }}
            >
              Back
            </button>
          )}
          {step < last ? (
            <button
              className="guide-next"
              type="button"
              onClick={() => {
                setPlaying(false);
                setStep(step + 1);
              }}
            >
              Next
            </button>
          ) : tour ? (
            <button
              type="button"
              className="guide-next"
              onClick={() => {
                close();
                onExplore(tour.result);
              }}
            >
              Show on map
            </button>
          ) : (
            <>
              <button type="button" onClick={close}>
                Explore
              </button>
              <button
                type="button"
                className="guide-next"
                disabled={busy}
                onClick={() => void startTour()}
              >
                {busy ? 'Loading…' : 'Take the tour'}
              </button>
            </>
          )}
        </footer>
      </dialog>
    </>
  );
}
