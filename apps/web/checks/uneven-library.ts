// Deterministic stress fixture. No source files, database or real data.
const themes = [
  'Customer Support',
  'Launch Planning',
  'Agent Memory',
  'Web Security',
  'Study Notes',
  'Household Budget',
  'Field Research',
  'Workshop Tools',
  'Creative Writing',
  'Garden Design',
  'Space Science',
  'Travel Plans',
];
export function unevenLibrary(count = 88) {
  const sizes = Array.from({ length: count }, (_, i) => 12 + ((i * 17) % 31));
  if (count === 88) sizes[0] += 3631 - sizes.reduce((a, b) => a + b, 0);
  const points = sizes.flatMap((size, i) =>
    Array.from({ length: size }, (_, j) => {
      const file = j % 6,
        a = i * 2.4,
        b = (file * Math.PI) / 3;
      const key = 'f' + i + '-' + file;
      return {
        brain_id: 'b' + i,
        brain_name:
          i === count - 1
            ? 'Inbox'
            : themes[i % themes.length] +
              (i >= themes.length
                ? ' ' + (1 + Math.floor(i / themes.length))
                : ''),
        note_id: 'n' + i + '-' + j,
        primary_source_id: key,
        sources: [{ id: key, label: 'Field report ' + i + '-' + file }],
        x: Math.cos(a) * 10 + Math.cos(b) + 0.4 * Math.cos(j * 1.91),
        y: Math.sin(a) * 10 + Math.sin(b) + 0.4 * Math.sin(j * 1.91),
        z: Math.sin(i) * 3 + 0.4 * Math.sin(j * 1.78),
      };
    }),
  );
  return {
    points,
    links: sizes
      .slice(0, Math.min(count - 2, 12))
      .map((_, i) => ({ from_id: 'b' + i, to_id: 'b' + (i + 1) })),
    samples: [],
    demo: false,
    files: [],
  };
}
