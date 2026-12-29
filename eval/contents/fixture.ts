import { readFileSync } from 'node:fs';
export type Note = { id: string; file: number; text: string };
export type Question = {
  q: number;
  query: string;
  hint: boolean;
  target: Note | null;
};
type FileRow = { file: number; title: string; date: string; notes: Note[] };
export function library(split: 'tune' | 'holdout') {
  const tuning = split === 'tune';
  let seed = tuning ? 40231 : 91344;
  function draw(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 2 ** 32);
  }
  function shuffle<T>(a: T[]) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = draw(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const lines = readFileSync(new URL(split + '.txt', import.meta.url), 'utf8')
    .trim()
    .split(/\r?\n/);
  const files: FileRow[] = [],
    questions: Question[] = [];
  const suffix = (
    tuning
      ? 'brief|receipts|rota|tour|notes|roster|archive|draft|minutes|report|checklist|calls|orders|review|schedule|budget|ideas|photos|quotes|log|plan|map|setup|diary|summary'
      : 'repairs|audit|list|results|workshop|summary|drawings|guide|debrief|delivery|tickets|costs|report|changes|handbook|forms|sketches|dispatch|survey|meeting|packing|check|feedback|log|notes'
  ).split('|');
  const actions = tuning
    ? [
        'Kim added a photo of ITEM to the shared folder.',
        'The ITEM checklist still needs a signature from Alex.',
        'We discussed ITEM for N minutes at the meeting.',
        'The diagram for ITEM is on page N.',
        'Cass filed N comments about ITEM after the visit.',
        'The group reviewed ITEM on day N.',
        'Use the green binder to record issues with ITEM.',
        'The budget includes N pounds for the ITEM review.',
        'There are N boxes marked ITEM in the store.',
        'The guest made N suggestions for ITEM.',
        'Only the first N pages describe ITEM.',
      ]
    : [
        'The ITEM sketches arrived in envelope N.',
        'Send all ITEM questions to the coordinator.',
        'Team N volunteered to document ITEM.',
        'Lee attached N illustrations of ITEM.',
        'There were N errors in the ITEM index.',
        'Archive the ITEM paperwork in drawer N.',
        'The next agenda reserves N minutes for ITEM.',
        'A photo of ITEM appears on slide N.',
        'Dev requested a second opinion on ITEM.',
        'A new ITEM sketch arrived on day N.',
        'The ITEM handout is available at counter N.',
      ];
  for (let d = 0; d < 15; d++) {
    const [topic, title, words] = lines[d * 5].split('|'),
      items = words.split(',');
    const [hint, fact, previous] = lines[d * 5 + 1].split('|');
    const group: FileRow[] = [];
    for (let j = 0; j < (d < 10 ? 27 : 26); j++) {
      const label =
        j < 2
          ? title
          : j % 7 === 0
            ? (tuning ? 'FO' : 'RX') + (500 + draw(490))
            : topic + ' ' + suffix[j - 2];
      const month =
        j === 0
          ? d === 2
            ? 12
            : 10 + draw(3)
          : j === 1
            ? 1 + draw(3)
            : 1 + draw(12);
      const date = '2026-' + String(month).padStart(2, '0') + '-08';
      const count =
        j === 3 || j === 6
          ? 42 + draw(13)
          : 2 + draw(5) + (draw(5) === 0 ? 1 : 0);
      const notes: Note[] = [];
      const make = (text: string) => ({ id: '', file: 0, text });
      const entry = { title: label, date, file: 0, notes };
      files.push(entry);
      group.push(entry);
      if (j === 1) {
        // Alternate true revisions and sibling documents with shared passages.
        notes.push(
          make(
            d % 2 === 0
              ? previous
              : topic + ' had a separate planning session on Tuesday.',
          ),
        );
        for (const n of group[0].notes.slice(1))
          notes.push(
            make(
              questions.some((q) => q.target === n)
                ? topic + ' scheduled a follow-up discussion for Thursday.'
                : n.text,
            ),
          );
        continue;
      }
      if (j === 0) {
        const target = make(fact);
        notes.push(target);
        questions.push({ q: 0, query: hint, hint: true, target });
      }
      for (const k of [2, 3]) {
        const destination =
          k === 2 ? [3, 4, 7, 10, 0][d % 5] : [6, 14, 8, 5, 9][d % 5];
        if (j !== destination) continue;
        const [query, answer] = lines[d * 5 + k].split('|');
        const target = make(answer);
        notes.push(target);
        questions.push({ q: 0, query, hint: false, target });
      }
      const samples = shuffle(
        items.flatMap((item) =>
          actions.map((action) => action.replace('ITEM', item)),
        ),
      );
      while (notes.length < count) {
        const phrase = samples.pop()!.replace(/\bN\b/, String(1 + draw(90)));
        notes.push(
          make(topic + ' ' + suffix[Math.max(0, j - 2)] + ' — ' + phrase),
        );
      }
    }
    questions.push({
      q: 0,
      query: lines[d * 5 + 4],
      hint: false,
      target: null,
    });
  }
  shuffle(files).forEach((row, i) => {
    row.file = i + 1;
    shuffle(row.notes).forEach((note, k) => {
      note.file = i + 1;
      note.id =
        String(i + 1).padStart(3, '0') + '-' + String(k + 1).padStart(2, '0');
    });
  });
  shuffle(questions).forEach((item, i) => (item.q = i + 1));
  const sections = [
    'File number, note count, untrusted title. Import date above each group.',
  ];
  for (const date of [...new Set(files.map((f) => f.date))].sort()) {
    sections.push(date);
    for (const f of files.filter((f) => f.date === date))
      sections.push(f.file + ' ' + f.notes.length + ' ' + f.title);
  }
  const contents = sections.join('\n');
  const packet =
    contents +
    '\n\nQuestions\n' +
    questions.map((r) => r.q + ' ' + r.query).join('\n') +
    '\n';
  return {
    files,
    questions,
    contents,
    packet,
    notes: files.flatMap((f) => f.notes),
  };
}
