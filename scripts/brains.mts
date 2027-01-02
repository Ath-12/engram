// Main brains belong to the person: a list file names them, and a second file
// sorts the notes into them. No command here calls an AI provider.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { describeFailure } from '../packages/core/src/failure.ts';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import {
  applyMainBrainList,
  MainBrainListError,
  MainBrainMigrationError,
  parseMainBrainList,
} from '../packages/core/src/main-brain-list.ts';
import {
  applyAnswers,
  exportParts,
  NoMainBrainsError,
  NoteChoiceError,
  plural,
  readSortableNotes,
  receiptLines,
  setByHand,
  undoSorting,
  type AnswerProblem,
  type ExportedNote,
} from '../packages/core/src/main-brain-sorting.ts';
import {
  oneLine,
  UnknownMainBrainError,
} from '../packages/core/src/main-brains.ts';
import { countTokens } from '../packages/core/src/tokenizer.ts';
import { mapReply } from '../packages/mcp/src/reply.ts';

const usage = `Usage:
  pnpm brains list <file> [--run] [--delete]
  pnpm brains export [--all]
  pnpm brains sort <folder> [--run] [--replace-hand]
  pnpm brains undo [--run]
  pnpm brains set --note <id> --brain "<name>"
  pnpm brains sample`;
const mapTokens = 600;
const sampleSize = 50;
const checkOnly = 'Check only. Nothing was changed.';

class BrainsArgumentsError extends Error {}
class BrainsDatabaseError extends Error {}
/** A file problem that the person can fix. The message is a fixed text. */
class BrainsFileError extends Error {}

interface Context {
  pool: Pool;
  folder: string;
  write: (line: string) => void;
}

// Splits "file --run" into the values and the flags, and refuses the rest.
function readArguments(args: string[], values: number, allowed: string[]) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const plain = args.filter((arg) => !arg.startsWith('--'));
  if (
    plain.length !== values ||
    new Set(flags).size < flags.length ||
    flags.some((flag) => !allowed.includes(flag))
  )
    throw new BrainsArgumentsError();
  return { plain, has: (flag: string) => flags.includes(flag) };
}

async function readUtf8(path: string) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      await readFile(path),
    );
  } catch (error) {
    throw new BrainsFileError(
      error instanceof TypeError
        ? 'The file is not UTF-8 text. Save it as UTF-8 first.'
        : 'Could not read the file. Check its path.',
    );
  }
}

/** Exports hold private notes, so Git must never be able to track them. */
async function preparePrivateFolder(folder: string) {
  const probe = join(folder, 'private.md');
  const { status } = spawnSync('git', ['check-ignore', '-q', '--', probe], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    stdio: 'ignore',
    windowsHide: true,
  });
  // 1 means that Git would track it. Other values mean there is no repository.
  if (status === 1)
    throw new BrainsFileError(
      'Git could track this folder. Nothing was written.',
    );
  await mkdir(folder, { recursive: true, mode: 0o700 });
}

const writePrivate = (path: string, content: string) =>
  writeFile(path, content, { flag: 'wx', mode: 0o600 });

async function list(args: string[], { pool, write }: Context) {
  const { plain, has } = readArguments(args, 1, ['--run', '--delete']);
  const brains = parseMainBrainList(await readUtf8(plain[0]));
  const plan = await applyMainBrainList(
    brains,
    { run: has('--run'), allowDelete: has('--delete') },
    { pool },
  );
  const total = plan.map.brains.length;
  if (!plan.changed) {
    write(`Nothing to change. ${plural(total, 'main brain')}.`);
    return 0;
  }
  if (!has('--run')) write(checkOnly);
  const show = (title: string, items: string[]) => {
    if (items.length) write(`${title}: ${items.join(', ')}`);
  };
  show('Add', plan.added);
  show(
    'Bring back',
    plan.restored.map(
      ({ name, notes }) => `${name} (${plural(notes, 'note')})`,
    ),
  );
  show(
    'Rename',
    plan.renamed.map(({ from, to }) => `${from} to ${to}`),
  );
  show('New description', plan.described);
  if (plan.reordered) write('The order changes.');
  for (const { name, notes } of plan.deleted)
    write(
      `Delete: ${name} (${plural(notes, 'note')}${notes ? ' go to Unsorted' : ''})`,
    );
  const tokens = countTokens(mapReply(plan.map));
  write(
    `The map for an AI takes ${tokens} tokens.${tokens > mapTokens ? ` That is more than ${mapTokens}, so shorten some descriptions.` : ''}`,
  );
  if (plan.needsLeave) {
    write(
      'A main brain that holds notes would be deleted. If you want that, add --delete. To rename it instead, write "New name (was Old name): description".',
    );
    return has('--run') ? 1 : 0;
  }
  write(
    plan.applied
      ? `Applied. ${plural(total, 'main brain')}.`
      : 'To apply it, run the same command with --run.',
  );
  return 0;
}

async function exportNotes(args: string[], { pool, folder, write }: Context) {
  const { has } = readArguments(args, 0, ['--all']);
  const { brains, notes } = await readSortableNotes({ pool });
  const wanted = notes.filter(({ sorted }) => has('--all') || !sorted);
  const differ = notes.filter((note) => note.originalsDiffer).length;
  if (!wanted.length) {
    write('Every note is sorted. To sort them again, add --all.');
    return 0;
  }
  const exported = exportParts(wanted, brains);
  await preparePrivateFolder(folder);
  const created = new Date().toISOString();
  const path = join(
    folder,
    `export-${created.slice(0, 10)}-${randomUUID().slice(0, 8)}`,
  );
  await mkdir(path, { mode: 0o700 });
  for (const { name, content } of exported.parts)
    await writePrivate(join(path, name), content);
  await writePrivate(
    join(path, 'notes.json'),
    JSON.stringify({ created, notes: exported.notes }),
  );
  const tokens = exported.parts.reduce((sum, part) => sum + part.tokens, 0);
  write(
    `Notes: ${wanted.length} in ${plural(exported.parts.length, 'part')}. Already sorted and left out: ${notes.length - wanted.length}.`,
  );
  write(
    `Tokens: ${tokens}, or ${Math.round(tokens / wanted.length)} per note.`,
  );
  if (differ) write(`Merged notes whose originals differ: ${differ}.`);
  write(`Folder: ${path}`);
  write(
    'These files hold your notes, and Git ignores them. Ask Claude to read every part and to write the answers file that each part names.',
  );
  write(`Then check the answers: pnpm brains sort "${path}"`);
  return 0;
}

const problemTitles: Record<AnswerProblem['kind'], string> = {
  unknown_id: 'Unknown IDs',
  unknown_name: 'Unknown main brains',
  repeated_id: 'Repeated IDs',
  unclear_line: 'Lines that are not an ID and a name',
};

async function sort(args: string[], { pool, write }: Context) {
  const { plain, has } = readArguments(args, 1, ['--run', '--replace-hand']);
  const path = resolve(plain[0]);
  let exported: ExportedNote[];
  try {
    ({ notes: exported } = JSON.parse(
      await readFile(join(path, 'notes.json'), 'utf8'),
    ) as { notes: ExportedNote[] });
  } catch {
    throw new BrainsFileError(
      'This is not an export folder. Pass the folder that pnpm brains export printed.',
    );
  }
  const names = (await readdir(path))
    .filter((name) => /^answers.*\.txt$/iu.test(name))
    .sort();
  if (!names.length)
    throw new BrainsFileError('The folder has no answers file yet.');
  const files = await Promise.all(
    names.map(async (name) => ({
      name,
      content: await readUtf8(join(path, name)),
    })),
  );
  if (has('--run')) await preparePrivateFolder(path);
  const result = await applyAnswers(
    files,
    exported,
    { run: has('--run'), replaceHand: has('--replace-hand') },
    { pool },
  );
  const { problems, missing, gone, byHand, unchanged, changes } = result;
  if (!result.runId) write(checkOnly);
  for (const [kind, title] of Object.entries(problemTitles)) {
    const found = problems.filter((problem) => problem.kind === kind);
    if (!found.length) continue;
    write(`${title}: ${found.length}`);
    for (const { place, value } of found.slice(0, 10))
      write(`  ${place}  ${oneLine(value).slice(0, 60)}`);
    if (found.length > 10) write(`  and ${found.length - 10} more`);
  }
  const count = (title: string, { length }: unknown[]) => {
    if (length) write(`${title}: ${length}`);
  };
  count('Missing notes', missing);
  for (const part of new Set(missing.map(({ part }) => part)))
    write(
      `  part-${part}.md: ${missing.filter((note) => note.part === part).length}`,
    );
  count('No longer in the library', gone);
  count('Chosen by hand, left alone', byHand);
  count('Already there', unchanged);
  if (problems.length) {
    write(
      'Correct the answers file first. Nothing can be applied before that.',
    );
    return 1;
  }
  if (!changes.length) {
    write('Nothing to change.');
    return 0;
  }
  const receipt = receiptLines(changes, result.brains);
  for (const line of receipt) if (!line.startsWith(' ')) write(line);
  if (!result.runId) {
    write('To apply it, run the same command with --run.');
    return 0;
  }
  write(`Applied. Sorted notes: ${changes.length}.`);
  const receiptPath = join(path, `receipt-${result.runId.slice(0, 8)}.txt`);
  try {
    await writePrivate(receiptPath, `${receipt.join('\n')}\n`);
    write(`Receipt with the files: ${receiptPath}`);
  } catch {
    write('The sorting is saved, but its receipt could not be written.');
  }
  write('To take it back: pnpm brains undo');
  return 0;
}

async function undo(args: string[], { pool, write }: Context) {
  const { has } = readArguments(args, 0, ['--run']);
  const last = await undoSorting({ run: has('--run') }, { pool });
  if (!last) {
    write('There is no sorting to undo.');
    return 0;
  }
  if (!has('--run')) write(checkOnly);
  write(
    `${has('--run') ? 'Undone' : 'The last sorting'}: ${last.createdAt.toISOString()}, ${plural(last.notes, 'note')}.`,
  );
  write(
    has('--run')
      ? 'Each of these notes is back where it was before.'
      : 'To undo it, run pnpm brains undo --run',
  );
  return 0;
}

async function set(args: string[], { pool, write }: Context) {
  const [noteFlag, noteId, brainFlag, mainBrain] = args;
  if (
    args.length !== 4 ||
    noteFlag !== '--note' ||
    !/^[0-9a-f]{8}[0-9a-f-]{0,28}$/iu.test(noteId) ||
    brainFlag !== '--brain' ||
    !mainBrain.trim()
  )
    throw new BrainsArgumentsError();
  const saved = await setByHand({ noteId, mainBrain }, { pool });
  write(`Note ${saved.noteId.slice(0, 8)} is now in ${saved.name}.`);
  return 0;
}

function drawSample<T>(items: readonly T[], size: number) {
  return items
    .map((item) => ({ item, place: Math.random() }))
    .sort((a, b) => a.place - b.place)
    .slice(0, size)
    .map(({ item }) => item);
}

async function sample(args: string[], { pool, folder, write }: Context) {
  readArguments(args, 0, []);
  const { brains, notes } = await readSortableNotes({ pool });
  const chosen = drawSample(notes, sampleSize);
  const open = notes.filter(({ sorted }) => !sorted).length;
  const content = [
    '# Private worksheet: is each note in the right main brain?',
    '',
    'Write yes or no after each note. Unsorted is right only if the note fits no main brain or is an advert.',
    'The sorting passes if at least 45 of 50 are right. Otherwise improve the list and sort again.',
    '',
    ...brains.map(({ name, description }) => `- ${name}: ${description}`),
    ...chosen.flatMap(({ id, text, group, heading, mainBrain }, index) => [
      '',
      `## ${index + 1}. ${mainBrain}`,
      '',
      oneLine(text),
      '',
      `From: ${oneLine(group)}${heading ? `, ${oneLine(heading)}` : ''} (${id.slice(0, 8)})`,
      '',
      'Right (yes or no):',
    ]),
  ].join('\n');
  await preparePrivateFolder(folder);
  const path = join(folder, `sample-${randomUUID().slice(0, 8)}.md`);
  await writePrivate(path, `${content}\n`);
  write(`Notes: ${chosen.length}.`);
  if (open)
    write(
      `${plural(open, 'note')} in the library ${open === 1 ? 'is' : 'are'} not sorted yet, and may be in the sample as Unsorted.`,
    );
  write(`Worksheet: ${path}`);
  return 0;
}

const commands = { list, export: exportNotes, sort, undo, set, sample };

export async function runBrainsCli(
  [command, ...args]: string[],
  {
    env = process.env,
    write = (line) => console.log(line),
    folder = fileURLToPath(new URL('../.cache/main-brains', import.meta.url)),
  }: {
    env?: NodeJS.ProcessEnv;
    write?: (line: string) => void;
    folder?: string;
  } = {},
): Promise<number> {
  if (!Object.hasOwn(commands, command ?? '')) throw new BrainsArgumentsError();
  if (!env.DATABASE_URL?.trim()) throw new BrainsDatabaseError();
  const pool = createIngestPool(env);
  try {
    return await commands[command as keyof typeof commands](args, {
      pool,
      folder,
      write,
    });
  } finally {
    await pool.end();
  }
}

export function formatBrainsError(error: unknown): string {
  if (error instanceof BrainsArgumentsError) return usage;
  if (error instanceof BrainsDatabaseError)
    return 'Set DATABASE_URL to the Engram app connection.';
  if (error instanceof MainBrainMigrationError)
    return 'Run pnpm db:migrate first.';
  if (error instanceof NoMainBrainsError)
    return 'There are no main brains yet. Apply a list with pnpm brains list first.';
  if (error instanceof UnknownMainBrainError)
    return `There is no main brain with that name. Use one of: ${error.names.join(', ')}.`;
  if (error instanceof NoteChoiceError)
    return error.matches
      ? `That ID matches ${error.matches} notes. Use more of its characters.`
      : 'No searchable note has that ID.';
  if (error instanceof MainBrainListError || error instanceof BrainsFileError)
    return error.message;
  return `Stopped. ${describeFailure(error)} Nothing was changed.`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runBrainsCli(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error: unknown) => {
      console.error(formatBrainsError(error));
      process.exitCode = 1;
    },
  );
}
