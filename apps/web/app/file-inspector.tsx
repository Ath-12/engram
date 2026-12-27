'use client';
import { brainTitle } from './map-model';
import { useEffect, useState } from 'react';
import type { LibraryFile, FileNote, MapBrain } from './map-model';
import { NoteEvidence } from './search-results';

const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
export function FileInfo({ file }: { file: LibraryFile }) {
  return (
    <span>
      {file.count} {file.count === 1 ? 'note' : 'notes'} ·{' '}
      <time dateTime={file.imported}>
        {date.format(new Date(file.imported))}
      </time>
    </span>
  );
}

export function FileInspector({
  file,
  brains,
  onBrain,
  onClose,
}: {
  file: LibraryFile;
  brains: MapBrain[];
  onBrain: (id: string) => void;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState<FileNote[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch('/api/map/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileId: file.id }),
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) setNotes(data.notes);
        else setError(data.message ?? 'Unable to load file notes.');
      } catch {
        if (!controller.signal.aborted) setError('Unable to load file notes.');
      }
    })();
    return () => controller.abort();
  }, [file.id]);
  return (
    <section className="file-inspector">
      <button className="clear" type="button" onClick={onClose}>
        Close file
      </button>
      <small>Imported file</small>
      <h2>{file.label}</h2>
      <p>
        <FileInfo file={file} />
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !notes ? (
        <p role="status">Loading notes…</p>
      ) : !notes.length ? (
        <p>No searchable notes in this file.</p>
      ) : (
        notes.map((note) => (
          <article key={note.id}>
            {brains.some((brain) => brain.id === note.brain_id) ? (
              <button
                className="brain-link"
                type="button"
                onClick={() => onBrain(note.brain_id)}
              >
                {brainTitle(note.brain_name)} <span aria-hidden="true">↗</span>
              </button>
            ) : (
              <small>{brainTitle(note.brain_name)} · Awaiting layout</small>
            )}
            <details>
              <summary>{note.text}</summary>
              <NoteEvidence note={note} />
            </details>
          </article>
        ))
      )}
    </section>
  );
}
