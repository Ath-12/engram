import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { Tiktoken } from 'js-tiktoken/lite';
import ranks from 'js-tiktoken/ranks/o200k_base';

const topics: ReadonlyArray<readonly [string, RegExp]> = [
  ['Agent workflows', /\b(?:ai agents?|agentic|multi.agent|orchestrat\w+|tool calls?)\b/gi],
  ['AI coding', /\b(?:coding|debugging|code review|software development|refactor\w*|codex)\b/gi],
  ['AI models and prompting', /\b(?:llms?|language models?|prompt\w*|inference|fine.tun\w+)\b/gi],
  ['Knowledge and retrieval', /\b(?:retrieval|rag|embeddings?|second brain|knowledge base|context window|memory)\b/gi],
  ['AI tools and adoption', /\b(?:claude|chatgpt|gemini|automation|workflows?|productivity)\b/gi],
  ['Marketing and outreach', /\b(?:marketing|outreach|cold emails?|sales|leads|prospect\w*)\b/gi],
  ['Business and product', /\b(?:customers?|founders?|startups?|products?|business|pricing|revenue)\b/gi],
  ['Learning and research', /\b(?:learn\w*|teach\w*|research|students?|tutorials?|education)\b/gi],
  ['Infrastructure and deployment', /\b(?:deploy\w*|hosting|servers?|databases?|infrastructure|docker|cloud)\b/gi],
  ['Safety and evaluation', /\b(?:privacy|security|safety|evaluation|benchmarks?|risk|reliability)\b/gi],
];

const devanagariTopics: ReadonlyArray<readonly [string, RegExp]> = [
  ['Agent workflows', /एजेंट|ऑर्केस्ट्रेशन/gu],
  ['AI coding', /कोडिंग|प्रोग्रामिंग|सॉफ्टवेयर|कोडेक्स/gu],
  ['AI models and prompting', /एलएलएम|एआई मॉडल|लैंग्वेज मॉडल|प्रॉम्प्ट|प्रोम्प्ट/gu],
  ['Knowledge and retrieval', /एम्बेडिंग|मेमोरी|नॉलेज बेस|कॉन्टेक्स्ट/gu],
  ['AI tools and adoption', /चैट\s?जीपीटी|क्लॉड|जेमिनी|ऑटोमेशन|वर्कफ़्लो/gu],
  ['Marketing and outreach', /मार्केटिंग|आउटरीच|कोल्ड ईमेल|सेल्स/gu],
  ['Business and product', /बिज़नेस|बिजनेस|स्टार्टअप|कस्टमर|रेवेन्यू|प्रोडक्ट/gu],
  ['Learning and research', /रिसर्च|ट्यूटोरियल|एजुकेशन|अध्ययन/gu],
  ['Infrastructure and deployment', /डिप्लॉय|होस्टिंग|सर्वर|डेटाबेस|डॉकर/gu],
  ['Safety and evaluation', /प्राइवेसी|सिक्योरिटी|सुरक्षा|मूल्यांकन|बेंचमार्क/gu],
];

function guessTopics(text: string) {
  const headings = [...text.matchAll(/^ {0,3}#{1,6}[ \t]+(.+)$/gm)].map((match) => match[1]).join(' ');
  const opening = text.trim().split(/\s+/u, 500).join(' ');
  const scores = new Map<string, number>();
  for (const [label, pattern] of [...topics, ...devanagariTopics]) {
    const matches = (headings.match(pattern)?.length ?? 0) * 2 + (opening.match(pattern)?.length ?? 0);
    if (matches) scores.set(label, (scores.get(label) ?? 0) + matches);
  }
  return [...scores].sort(([, a], [, b]) => b - a).slice(0, 3).map(([label]) => label);
}

const args = process.argv.slice(2);
if (!(args.length === 1 || (args.length === 2 && args[1] === '--public')) || args[0].startsWith('--')) {
  console.error('Usage: node --experimental-strip-types scripts/inventory/inventory.mts <data directory> [--public]');
  process.exit(2);
}

const root = resolve(args[0]);
const publicOnly = args[1] === '--public';
const entries = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => !entry.isDirectory())
  .map((entry) => ({ file: relative(root, join(entry.parentPath, entry.name)), regular: entry.isFile() }))
  .sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
const tokenizer = new Tiktoken(ranks);
const decoder = new TextDecoder('utf-8', { fatal: true });
let totalTokens = 0;
let incomplete = false;

for (const [index, { file, regular }] of entries.entries()) {
  const id = `file-${String(index + 1).padStart(2, '0')}`;
  const extension = extname(file).toLowerCase();
  const type = extension === '.md' ? 'Markdown' : extension === '.txt' ? 'Plain text' : 'Unsupported';
  const identity = publicOnly ? { id, type } : { id, file, type };
  if (!regular || type === 'Unsupported') {
    incomplete = true;
    console.log(JSON.stringify({ ...identity, error: 'Unsupported file type' }));
    continue;
  }
  try {
    const bytes = await readFile(join(root, file));
    const text = decoder.decode(bytes);
    if (text.includes('\0')) throw new Error();
    let characters = 0;
    for (const _character of text) characters++;
    const tokens = tokenizer.encode(text, [], []).length;
    totalTokens += tokens;
    console.log(JSON.stringify({ ...identity, bytes: bytes.length, characters, tokens, topics: guessTopics(text) }));
  } catch {
    incomplete = true;
    console.log(JSON.stringify({ ...identity, error: 'Unable to count UTF-8 text' }));
  }
}

console.log(JSON.stringify({ files: entries.length, totalTokens, complete: !incomplete }));
if (incomplete) process.exitCode = 1;
