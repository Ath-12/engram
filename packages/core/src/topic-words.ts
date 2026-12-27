const ignored = new Set(
  'about above after again against also among and are around been before being below between both but can could did does during each example file files for from had has have here how into its just like may more most must need new note notes not now one only other our out over same should some source such than that the their them then there these they this those through topic two under use used using very was were what when where which while will with would you your'.split(
    ' ',
  ),
);
export function legacyName(name: string) {
  return /^(?:Brain|Topic) [0-9a-f]{8}(?: (?:\(\d+\)|\d+))?$/iu.test(name);
}

type Member = { name: string; text: string; labels: string[] };
// Same ranking as the dream worker. Count notes, not repeated words, and
// discount terms shared by several brains. No excerpts leave the server.
export function topicWords(rows: Member[], existing: string[]) {
  const blocked = new Set(ignored);
  for (const { labels } of rows)
    for (const label of labels)
      for (const word of label.toLowerCase().match(/\p{L}+/gu) ?? [])
        blocked.add(word);
  const counts = new Map<string, Map<string, number>>();
  const frequency = new Map<string, number>();
  for (const { name, text } of rows) {
    const votes = counts.get(name) ?? new Map<string, number>();
    counts.set(name, votes);
    const tokens = text
      .toLowerCase()
      .split(/\s+/u)
      .map((t) => t.replace(/^[.,;:!?()[\]]+|[.,;:!?()[\]]+$/gu, ''));
    for (const w of new Set(tokens)) {
      if (blocked.has(w) || !/^\p{L}{3,18}$/u.test(w)) continue;
      if (!votes.has(w)) frequency.set(w, (frequency.get(w) ?? 0) + 1);
      votes.set(w, (votes.get(w) ?? 0) + 1);
    }
  }
  const names = new Map<string, string>();
  const used = new Set(existing.map((n) => n.toLowerCase()));
  for (const name of [...counts.keys()].sort()) {
    if (!legacyName(name)) continue;
    const votes = counts.get(name)!;
    const score = (w: string) => votes.get(w)! / frequency.get(w)!;
    const terms = [...votes.keys()]
      .sort((a, b) => score(b) - score(a) || (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, 3);
    const joined = terms.join(', ');
    const title =
      terms.length < 2
        ? 'Related notes'
        : joined[0].toUpperCase() + joined.slice(1);
    let value = title;
    for (let i = 2; used.has(value.toLowerCase()); i++)
      value = title + ' (' + i + ')';
    used.add(value.toLowerCase());
    names.set(name, value);
  }
  return names;
}
