import { library } from './fixture.ts';
import { prepare } from './current.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
const { notes, contents, questions } = library('tune');
console.log(notes.length, countTokens(contents));
const current = await prepare(notes);
let hits = 0;
for (const { target, query } of questions) {
  if (!target) continue;
  const ok = (await current(query, notes)).some((n) => n.id === target.id);
  if (ok) hits++;
}
console.log({ hits });
