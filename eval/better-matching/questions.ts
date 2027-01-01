// The rules for the new questions, checked by code. Nobody reads the questions
// before the holdout has run, so problems name an ID and a reason only.
import type { FileKind, LibraryFile } from '../source-reading/library.ts';

export const counts: Record<FileKind, number> = {
  transcript: 24,
  structured: 14,
  short: 10,
};
export const minDetails = 12;
// A question may share at most this many words in a row with its quote.
export const maxSharedRun = 4;

export interface NewQuestion {
  id: string;
  group: FileKind;
  // Needs one specific detail from a long transcript.
  detail: boolean;
  question: string;
  answer: string;
  file: string;
  quote: string;
}

const wordsOf = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

function sharedRun(first: string, second: string) {
  const own = wordsOf(first);
  const other = ` ${wordsOf(second).join(' ')} `;
  let longest = 0;
  for (let end = 1; end <= own.length; end++)
    if (other.includes(` ${own.slice(end - longest - 1, end).join(' ')} `))
      longest++;
  return longest;
}

/** The chunks that hold the whole quote. Neighbouring chunks may overlap. */
export function chunksOfQuote(file: LibraryFile, quote: string) {
  const at = file.text.indexOf(quote);
  const start = Buffer.byteLength(file.text.slice(0, at));
  const end = start + Buffer.byteLength(quote);
  return file.source.chunks
    .filter(
      ({ locator }) => locator.startByte <= start && locator.endByte >= end,
    )
    .map(
      ({ ordinal }) =>
        `${file.id}-${String(ordinal).padStart(2, '0')}` as string,
    );
}

export function questionProblems(
  questions: readonly NewQuestion[],
  files: ReadonlyMap<string, LibraryFile>,
) {
  const problems: string[] = [];
  for (const [index, entry] of questions.entries()) {
    const { id, group, detail, question, answer, quote } = entry;
    const add = (reason: string) => problems.push(`${id}: ${reason}`);
    if (id !== `N${String(index + 1).padStart(2, '0')}`)
      add('IDs must run from N01 in order');
    if (!question?.trim() || !answer?.trim() || !quote?.trim())
      add('question, answer and quote must all have text');
    const file = files.get(entry.file);
    if (!file) {
      add('unknown file');
      continue;
    }
    if (file.kind !== group) add('the group does not match the file');
    if (detail && group !== 'transcript')
      add('only transcript questions can be marked as detail');
    const found = file.text.split(quote).length - 1;
    if (found !== 1) add(`the quote occurs ${found} times in the file`);
    else if (!chunksOfQuote(file, quote).length)
      add('the quote crosses a chunk border, choose a shorter one');
    if (sharedRun(question, quote) > maxSharedRun)
      add(`shares more than ${maxSharedRun} words in a row with the quote`);
  }
  for (const [group, expected] of Object.entries(counts)) {
    const own = questions.filter((entry) => entry.group === group);
    if (own.length !== expected)
      problems.push(`${group}: ${own.length} questions instead of ${expected}`);
    const perFile = new Map<string, number>();
    for (const { file } of own) perFile.set(file, (perFile.get(file) ?? 0) + 1);
    const most = { transcript: 4, structured: 3, short: 1 }[group as FileKind];
    for (const [file, count] of perFile)
      if (count > most) problems.push(`${file}: more than ${most} questions`);
  }
  if (questions.filter(({ detail }) => detail).length < minDetails)
    problems.push(`fewer than ${minDetails} detail questions`);
  if (
    new Set(questions.map(({ question }) => question)).size !== questions.length
  )
    problems.push('two questions are the same');
  return problems;
}
