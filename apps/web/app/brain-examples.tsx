'use client';
import { useEffect, useState } from 'react';
export function BrainExamples({ id }: { id: string }) {
  const [examples, setExamples] = useState<{ id: string; text: string }[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/map/brain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ brainId: id }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setExamples(data.notes);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id]);
  if (error) return <p>Examples are temporarily unavailable.</p>;
  if (!examples) return <p role="status">Finding representative notes…</p>;
  return (
    <ul className="examples" aria-label="Representative notes">
      {examples.map((note) => (
        <li key={note.id}>{note.text}</li>
      ))}
    </ul>
  );
}
