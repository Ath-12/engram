// Builds the section trees for methods D and E.
//   trees.ts <set> packet   writes the untitled transcript sections
//   trees.ts <set> save     joins the titles and saves trees.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { loadLibrary, readSetName, type LibraryFile } from './library.ts';

export interface Section {
  id: string;
  title: string;
  position: string;
  tokens: number;
  start: number;
  end: number;
}
export type Trees = Record<string, Section[]>;
export const sectionCap = 1500;

function headingSections(file: LibraryFile): Section[] {
  const { text } = file;
  const heads: { level: number; title: string; start: number }[] = [];
  let fence = false;
  let frontMatter = text.startsWith('---\n');
  const bodyStart = frontMatter ? text.indexOf('\n---\n', 3) + 5 : 0;
  for (const match of text.matchAll(/[^\n]*\n|[^\n]+$/gu)) {
    if (match.index >= bodyStart) frontMatter = false;
    if (/^ {0,3}(?:```|~~~)/u.test(match[0])) fence = !fence;
    const head = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/u.exec(match[0]);
    if (!head || fence || frontMatter) continue;
    heads.push({
      level: head[1].length,
      title: head[2].replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1'),
      start: match.index,
    });
  }
  const spans = heads.map((head, index) => {
    const next = heads
      .slice(index + 1)
      .find(({ level }) => level <= head.level);
    return { ...head, end: next?.start ?? text.length };
  });
  const first = heads[0]?.start ?? text.length;
  if (text.slice(bodyStart, first).trim())
    spans.unshift({
      level: 1,
      title: 'Start of file',
      start: bodyStart,
      end: first,
    });
  const numbers: number[] = [];
  const base = Math.min(...spans.map(({ level }) => level));
  return spans.map(({ level, title, start, end }, index) => {
    const depth = level - base;
    while (numbers.length <= depth) numbers.push(0);
    numbers.length = depth + 1;
    numbers[depth]++;
    return {
      id: `${file.id}.${index + 1}`,
      title,
      position: numbers.join('.'),
      tokens: countTokens(text.slice(start, end)),
      start,
      end,
    };
  });
}

function transcriptSections(file: LibraryFile): Section[] {
  const sections: Section[] = [];
  const bytes = Buffer.from(file.text);
  const offset = (byte: number) => bytes.subarray(0, byte).toString().length;
  let open: Section | undefined;
  for (const chunk of file.source.chunks) {
    const start = offset(chunk.locator.startByte);
    const end = offset(chunk.locator.endByte);
    // Two or three chunks of up to 600 tokens make 800 to 1,500 tokens.
    if (open && countTokens(file.text.slice(open.start, end)) <= 1200)
      open.end = end;
    else {
      open = { id: '', title: '', position: '', tokens: 0, start, end };
      sections.push(open);
    }
  }
  const tail = sections.at(-1)!;
  const previous = sections.at(-2);
  if (
    previous &&
    countTokens(file.text.slice(tail.start, tail.end)) < 800 &&
    countTokens(file.text.slice(previous.start, tail.end)) <= 1500
  ) {
    previous.end = tail.end;
    sections.pop();
  }
  return sections.map((section, index) => {
    const body = file.text.slice(section.start, section.end);
    return {
      ...section,
      id: `${file.id}.${index + 1}`,
      position: /^\[([\d:]+)\]/u.exec(body)?.[1] ?? String(index + 1),
      tokens: countTokens(body),
    };
  });
}

export function renderTree(file: LibraryFile, sections: Section[]) {
  return [
    `${file.id} ${file.label}`,
    ...sections.map(
      ({ id, title, position, tokens }) =>
        `  ${id} | ${position} | ${title} | ${tokens} tokens`,
    ),
  ].join('\n');
}

if (process.argv[1]?.endsWith('trees.ts')) {
  const set = readSetName(process.argv[2]);
  const files = loadLibrary(set);
  const transcripts = files.filter(({ kind }) => kind === 'transcript');
  if (process.argv[3] === 'packet') {
    const folder = join(process.env.BLIND_DIR!, `titles-${set}`);
    mkdirSync(folder, { recursive: true });
    for (const file of transcripts)
      writeFileSync(
        join(folder, `${file.id}.md`),
        transcriptSections(file)
          .map(
            ({ id, start, end }) =>
              `### SECTION ${id}\n\n${file.text.slice(start, end).trim()}\n`,
          )
          .join('\n'),
      );
  } else if (process.argv[3] === 'save') {
    const local = (name: string) => new URL(`${set}/${name}`, import.meta.url);
    const titles = JSON.parse(
      readFileSync(local('titles.json'), 'utf8'),
    ) as Record<string, string>;
    const trees: Trees = Object.fromEntries(
      files.map((file) => [
        file.id,
        file.kind === 'transcript'
          ? transcriptSections(file).map((section) => {
              if (!titles[section.id])
                throw new Error(`No title: ${section.id}`);
              return { ...section, title: titles[section.id] };
            })
          : headingSections(file),
      ]),
    );
    writeFileSync(local('trees.json'), JSON.stringify(trees, null, 1) + '\n');
    for (const file of files)
      console.log(
        file.id,
        trees[file.id].length,
        'sections',
        countTokens(renderTree(file, trees[file.id])),
        'tree tokens',
        trees[file.id].map(({ tokens }) => tokens).join(','),
      );
  } else throw new Error('Choose packet or save.');
}
