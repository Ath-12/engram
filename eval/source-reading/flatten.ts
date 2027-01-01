// Turns a Markdown document into something like a pasted video transcript:
// no headings, no markup, and a timestamp about every 150 spoken words.
const wordsPerBlock = 150;
const wordsPerMinute = 150;
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function plainLines(markdown: string): string[] {
  const body = markdown
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/u, '')
    .replace(/^ {0,3}(`{3,}|~{3,}|:{3,})[\s\S]*?^ {0,3}\1[`~:]*[ \t]*$/gmu, '')
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/<(script|style|iframe|svg|table)\b[\s\S]*?<\/\1>/giu, '')
    .replace(/^(?:import|export) .*$/gmu, '')
    .replace(/!\[[^\]]*\]\([^)]*\)(?:\{[^}]*\})?/gu, '')
    .replace(/<\/?[A-Za-z][^>]*>/gu, '');
  const lines: string[] = [];
  let continues = false;
  for (const raw of body.split(/\r?\n/u)) {
    if (/^ {0,3}#{1,6}(?:\s|$)/u.test(raw) || /^\s*$/u.test(raw)) {
      continues = false;
      continue;
    }
    if (/^[\s|:\-*_=]+$/u.test(raw)) {
      continues = false;
      continue;
    }
    const item = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+/u.test(raw);
    const row = /^\s*\|/u.test(raw);
    const text = raw
      .replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?/u, '')
      .replace(/\[\^[^\]]*\]:?/gu, '')
      .replace(/\{[^{}]*\}(?=`)/gu, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
      .replace(/\[([^\]]*)\]\[[^\]]*\]/gu, '$1')
      .replace(/^\||\|$/gu, '')
      .replace(/\s*\|\s*/gu, ', ')
      .replace(/(\*\*|__|`)/gu, '')
      .replace(/(^|[\s(“"])[*_](?=\S)([^*_\n]+)[*_]/gu, '$1$2')
      .replace(/\s+/gu, ' ')
      .trim();
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    if (continues && !item && !row) lines[lines.length - 1] += ' ' + text;
    else lines.push(text);
    continues = true;
  }
  return lines.map((line) => (/[.!?:;,”"')]$/u.test(line) ? line : line + '.'));
}

function clock(words: number): string {
  const seconds = Math.round((words / wordsPerMinute) * 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return `[${two(Math.floor(seconds / 60))}:${two(seconds % 60)}]`;
}

export function toTranscript(markdown: string): string {
  const blocks: string[] = [];
  let block: string[] = [];
  let blockWords = 0;
  let spoken = 0;
  const flush = () => {
    if (!block.length) return;
    blocks.push(`${clock(spoken)} ${block.join(' ')}`);
    spoken += blockWords;
    block = [];
    blockWords = 0;
  };
  for (const line of plainLines(markdown))
    for (const { segment } of sentences.segment(line)) {
      const sentence = segment.trim();
      if (!sentence) continue;
      block.push(sentence);
      blockWords += sentence.split(/\s+/u).length;
      if (blockWords >= wordsPerBlock) flush();
    }
  flush();
  return blocks.join('\n') + '\n';
}
