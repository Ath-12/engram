// Makes the notes the way an import does, with a subagent in place of the
// provider. Packets hold the exact production prompt and messages.
//   notes.ts <set> packets         writes one packet per subagent
//   notes.ts <set> check           checks quotes, writes the retry packet
//   notes.ts <set> save            adds the retried quotes, saves notes.json
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  distilChunk,
  validateDistillation,
  type DistillationInput,
  type DistilledNote,
} from '../../packages/core/src/distil.ts';
import { createLocalEmbedder } from '../../packages/core/src/embed.node.ts';
import { EmbeddingLengthError } from '../../packages/core/src/embed.ts';
import type { ChatMessage } from '../../packages/core/src/provider.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { loadLibrary, readSetName, type LibraryFile } from './library.ts';

const packetTokens = 12000;
const set = readSetName(process.argv[2]);
const step = process.argv[3];
const blind = process.env.BLIND_DIR;
const local = (path: string) => new URL(`${set}/${path}`, import.meta.url);

export interface SavedNote {
  id: string;
  file: string;
  chunk: string;
  text: string;
  quote: string;
  startByte: number;
  endByte: number;
}
interface Link {
  from: string;
  to: string;
  type: string;
  evidence: string;
}
interface Chunk {
  id: string;
  file: LibraryFile;
  input: DistillationInput;
}

const chunks: Chunk[] = loadLibrary(set).flatMap((file) =>
  file.source.chunks.map((chunk) => {
    const id = `${file.id}-${String(chunk.ordinal).padStart(2, '0')}`;
    return {
      id,
      file,
      input: {
        ...chunk,
        sourceId: file.id,
        sourceLabel: file.label,
        chunkId: id,
      },
    };
  }),
);

// Runs the production code until its first or second request and returns it.
async function captureRequest(
  input: DistillationInput,
  answers: unknown[] = [],
): Promise<readonly ChatMessage[]> {
  let captured: readonly ChatMessage[] = [];
  const pending = [...answers];
  await distilChunk(input, {
    generate({ messages, validate }) {
      captured = messages;
      if (!pending.length) return Promise.reject(new Error('captured'));
      return Promise.resolve({
        value: validate(pending.shift()),
        provider: 'capture',
        model: 'capture',
      });
    },
  }).catch(() => undefined);
  return captured;
}

const linkRules = `
## Extra step for this packet: links

After the notes of one FILE are written, you may also link notes of that same file. Allowed link types, always read as "from <type> to":
- because_of: "from" happened or was decided because of "to".
- replaces: "from" changes, replaces or cancels what "to" says.
- depends_on: "from" only holds if or after "to".
- same_subject: both state different facts about the same specific thing, such as one product, price or rule.
Give a link only when the file supports it. Each link needs "evidence": a short verbatim quote from that file, or a date written in it. Links are optional. An empty list is fine. Do not change the notes because of this step.`;

function packetFolder() {
  if (!blind) throw new Error('Set BLIND_DIR to a folder outside the repo.');
  const folder = join(blind, `notes-${set}`);
  mkdirSync(folder, { recursive: true });
  return folder;
}

async function writePackets() {
  const folder = packetFolder();
  const groups: Chunk[][] = [];
  for (const kind of ['long', 'short']) {
    let group: Chunk[] = [];
    let size = 0;
    for (const file of new Set(chunks.map((chunk) => chunk.file))) {
      if ((file.kind === 'short') !== (kind === 'short')) continue;
      const own = chunks.filter((chunk) => chunk.file === file);
      // Files stay whole where they fit, so links inside a file are possible.
      for (const part of kind === 'short' ? [own] : own.map((c) => [c])) {
        const tokens = part.reduce((n, c) => n + countTokens(c.input.text), 0);
        if (group.length && size + tokens > packetTokens) {
          groups.push(group);
          group = [];
          size = 0;
        }
        group.push(...part);
        size += tokens;
      }
    }
    if (group.length) groups.push(group);
  }
  for (const [index, group] of groups.entries()) {
    const [system] = await captureRequest(group[0].input);
    const short = group[0].file.kind === 'short';
    const requests = [];
    for (const chunk of group) {
      const user = (await captureRequest(chunk.input))[1].content;
      requests.push(
        `### CHUNK ${chunk.id}${short ? ` (FILE ${chunk.file.id})` : ''}\n${user}`,
      );
    }
    const shape = short
      ? '{"notes": {"<chunk id>": [{"text": "...", "supportingQuote": "..."}]}, "links": [{"from": "<chunk id>#<position of the note in that chunk, starting at 0>", "to": "<chunk id>#<position>", "type": "...", "evidence": "..."}]}'
      : '{"notes": {"<chunk id>": [{"text": "...", "supportingQuote": "..."}]}}';
    writeFileSync(
      join(folder, `packet-${index + 1}.md`),
      `This packet holds ${group.length} separate requests, one per chunk. Answer each one on its own, as if you had never seen the others. Never use text from another chunk. Every chunk ID must be a key in the answer, with [] if it has no reusable claim.

Save one JSON object of this shape, as valid JSON:
${shape}

## Instructions for every chunk

${system.content}
${short ? linkRules : ''}

## Requests

${requests.join('\n\n')}
`,
    );
  }
  console.log({ set, chunks: chunks.length, packets: groups.length });
}

function readAnswers() {
  const notes: Record<string, unknown> = {};
  const links: Link[] = [];
  const folder = local('raw-notes/');
  for (const name of readdirSync(folder).sort()) {
    if (!/^packet-\d+\.json$/u.test(name)) continue;
    const answer = JSON.parse(readFileSync(new URL(name, folder), 'utf8')) as {
      notes: Record<string, unknown>;
      links?: Link[];
    };
    Object.assign(notes, answer.notes);
    links.push(...(answer.links ?? []));
  }
  const missing = chunks.filter(({ id }) => !(id in notes));
  const unknown = Object.keys(notes).filter(
    (id) => !chunks.some((chunk) => chunk.id === id),
  );
  if (missing.length || unknown.length)
    throw new Error(
      `Missing ${missing.map(({ id }) => id).join()} unknown ${unknown.join()}`,
    );
  return { notes, links };
}

function firstPass() {
  const { notes, links } = readAnswers();
  const results = chunks.map((chunk) => ({
    chunk,
    ...validateDistillation(notes[chunk.id], chunk.input, 'distillation-v2'),
  }));
  return { notes, links, results };
}

const add = (counts: Record<string, number>, reason: string) =>
  (counts[reason] = (counts[reason] ?? 0) + 1);

async function check() {
  const { notes, results } = firstPass();
  const failed = results.filter(({ quoteFailures }) => quoteFailures.length);
  const dropped: Record<string, number> = {};
  for (const { droppedNotes } of results)
    for (const { reason } of droppedNotes) add(dropped, reason);
  console.log({
    written: Object.values(notes).flat().length,
    passed: results.reduce((n, r) => n + r.notes.length, 0),
    dropped,
    chunksToRetry: failed.length,
  });
  if (!failed.length) return;
  // Any chunk with one good and one bad quote reveals the production prompt.
  const sample = 'The gate opens at nine. The dog barks at cats.';
  const [system] = await captureRequest(
    {
      text: sample,
      ordinal: 0,
      locator: { startByte: 0, endByte: sample.length },
      sourceId: 'x',
      sourceLabel: 'x.md',
      chunkId: 'x',
    },
    [
      [
        {
          text: 'A gate opens at nine.',
          supportingQuote: 'The gate opens at nine.',
        },
        { text: 'A dog barks.', supportingQuote: 'The dog barked.' },
      ],
    ],
  );
  if (!system.content.includes('<dropped-notes-json>'))
    throw new Error('The quote retry prompt was not captured.');
  const requests = [];
  for (const { chunk, quoteFailures } of failed) {
    const user = (await captureRequest(chunk.input))[1].content;
    const asked = quoteFailures.map(
      ({ text, supportingQuote, problem }, index) => ({
        index,
        text,
        supportingQuote,
        problem,
      }),
    );
    requests.push(
      `### CHUNK ${chunk.id}\n${user}\n<dropped-notes-json>\n${JSON.stringify(asked).replaceAll('<', '\\u003c')}\n</dropped-notes-json>`,
    );
  }
  writeFileSync(
    join(packetFolder(), 'retry.md'),
    `This packet holds ${failed.length} separate requests, one per chunk. Answer each one on its own. Every chunk ID must be a key in the answer.

Save one JSON object of this shape, as valid JSON:
{"<chunk id>": [{"index": 0, "supportingQuote": "..."}]}

## Instructions for every chunk

${system.content}

## Requests

${requests.join('\n\n')}
`,
  );
}

async function save() {
  const { notes: written, links, results } = firstPass();
  const retryFile = local('raw-notes/retry.json');
  const retries = (
    existsSync(retryFile) ? JSON.parse(readFileSync(retryFile, 'utf8')) : {}
  ) as Record<string, { index: number; supportingQuote: string }[]>;
  const embed = createLocalEmbedder();
  const saved: SavedNote[] = [];
  const dropped: Record<string, number> = {};
  const droppedFirst: Record<string, number> = {};
  const ids = new Map<string, string>();
  let retried = 0;
  let recovered = 0;
  for (const { chunk, notes, droppedNotes, quoteFailures } of results) {
    for (const { reason } of droppedNotes) add(droppedFirst, reason);
    const answers = new Map(
      (retries[chunk.id] ?? []).map((a) => [a.index, a.supportingQuote]),
    );
    const asked = quoteFailures.flatMap(({ index, text }, position) => {
      const supportingQuote = answers.get(position);
      return supportingQuote?.trim() ? [{ index, text, supportingQuote }] : [];
    });
    retried += quoteFailures.length;
    const second = validateDistillation(
      asked.map(({ text, supportingQuote }) => ({ text, supportingQuote })),
      chunk.input,
      'distillation-quote-retry-v1',
      notes,
    );
    recovered += second.notes.length;
    for (const { index, reason } of droppedNotes)
      if (!quoteFailures.some((failure) => failure.index === index))
        add(dropped, reason);
    for (const [position, { problem }] of quoteFailures.entries())
      if (!answers.get(position)?.trim()) add(dropped, problem);
    for (const { reason } of second.droppedNotes) add(dropped, reason);

    const lost = new Set(droppedNotes.map(({ index }) => index));
    const kept = (written[chunk.id] as unknown[])
      .map((_, index) => index)
      .filter((index) => !lost.has(index));
    const secondLost = new Set(second.droppedNotes.map(({ index }) => index));
    const all: [number, DistilledNote][] = [
      ...notes.map((note, i): [number, DistilledNote] => [kept[i], note]),
      ...asked
        .filter((_, i) => !secondLost.has(i))
        .map(({ index }, i): [number, DistilledNote] => [
          index,
          second.notes[i],
        ]),
    ];
    for (const [position, note] of all.sort(([a], [b]) => a - b)) {
      try {
        await embed(note.text);
      } catch (error) {
        if (!(error instanceof EmbeddingLengthError)) throw error;
        add(dropped, 'embedding_too_long');
        continue;
      }
      const id = `${chunk.id}-n${String(position).padStart(2, '0')}`;
      ids.set(`${chunk.id}#${position}`, id);
      const { startByte, endByte } = note.citation.locator;
      saved.push({
        id,
        file: chunk.file.id,
        chunk: chunk.id,
        text: note.text,
        quote: note.supportingQuote,
        startByte,
        endByte,
      });
    }
  }
  const counts = {
    chunks: chunks.length,
    written: Object.values(written).flat().length,
    droppedFirst,
    quotesRetried: retried,
    quotesRecovered: recovered,
    droppedFinal: dropped,
    saved: saved.length,
  };
  writeFileSync(
    local('notes.json'),
    JSON.stringify({ counts, notes: saved }, null, 1) + '\n',
  );
  writeFileSync(
    local('links-within.json'),
    JSON.stringify(
      links.flatMap((link) => {
        const from = ids.get(link.from);
        const to = ids.get(link.to);
        return from && to ? [{ ...link, from, to }] : [];
      }),
      null,
      1,
    ) + '\n',
  );
  console.log(counts);
}

if (step === 'packets') await writePackets();
else if (step === 'check') await check();
else if (step === 'save') await save();
else throw new Error('Choose packets, check or save.');
