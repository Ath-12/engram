// Compares quotes on a normalised copy and returns the original source text.
// Only form may differ: whitespace, quote marks, hyphens and dashes, canonical
// Unicode composition and letter case. Compatibility forms such as "10²" and
// "102" stay different because folding them would change a number.

interface TextUnit {
  raw: string;
  cased: string;
  folded: string;
  start: number;
  end: number;
}

interface NormalisedText {
  units: TextUnit[];
  folded: string;
  // Maps an offset in `folded` to the unit starting there.
  unitAt: Map<number, number>;
}

export interface QuotePassage {
  text: string;
  start: number;
}
export type QuoteProblem = 'quote_not_found' | 'ambiguous_quote';

// Canonical composition never joins separate graphemes, so each one can be
// normalised alone while keeping its original position.
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const softHyphen = '\u00ad';
const singleQuotes = /^[\u2018-\u201b\u02bc]$/u;
const doubleQuotes = /^[\u201c-\u201f]$/u;
const dashes = /^[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]$/u;

function normalise(text: string): NormalisedText {
  const units: TextUnit[] = [];
  for (const { segment, index } of graphemes.segment(text)) {
    if (segment === softHyphen) continue;
    const end = index + segment.length;
    if (/^\s+$/u.test(segment)) {
      const last = units.at(-1);
      if (last?.cased === ' ') last.end = end;
      else
        units.push({
          raw: segment,
          cased: ' ',
          folded: ' ',
          start: index,
          end,
        });
      continue;
    }
    const cased = singleQuotes.test(segment)
      ? "'"
      : doubleQuotes.test(segment)
        ? '"'
        : dashes.test(segment)
          ? '-'
          : segment.normalize('NFC');
    units.push({
      raw: segment,
      cased,
      folded: cased.toLowerCase().normalize('NFC'),
      start: index,
      end,
    });
  }
  if (units[0]?.cased === ' ') units.shift();
  if (units.at(-1)?.cased === ' ') units.pop();

  const unitAt = new Map<number, number>();
  let folded = '';
  for (const [index, unit] of units.entries()) {
    unitAt.set(folded.length, index);
    folded += unit.folded;
  }
  unitAt.set(folded.length, units.length);
  return { units, folded, unitAt };
}

const isNumber = (value = '') => /^\p{N}/u.test(value);
const isLetter = (value = '') => /^\p{L}/u.test(value);
const isWord = (value = '') => isNumber(value) || isLetter(value);
// These scripts do not separate words with spaces.
const isUnspaced = (value = '') =>
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(
    value,
  );

function joinsWords(before?: TextUnit, joiner?: TextUnit, after?: TextUnit) {
  if (!before || !joiner || !after) return false;
  if (isNumber(before.cased) && isNumber(after.cased))
    return /^[-.,:/']$/u.test(joiner.cased);
  if (!isWord(before.cased) || !isWord(after.cased)) return false;
  // An en or em dash can separate clauses. A hyphen makes one compound word.
  return joiner.cased === "'" || /^[-\u2010\u2011]$/u.test(joiner.raw);
}

// Pasted transcripts can attach a timestamp to the next word, as in "0:07Keep".
function followsTimestamp(units: TextUnit[], index: number): boolean {
  const before = units
    .slice(Math.max(0, index - 9), index)
    .map(({ cased }) => cased)
    .join('');
  return /(?:^|[^\p{L}\p{N}:.,])\d{1,3}(?::\d{2}){1,2}$/u.test(before);
}

// A boundary inside a word or number can hide a negation, sign, digit or unit.
function cutsToken(units: TextUnit[], index: number): boolean {
  const before = units.at(index - 1);
  const after = units.at(index);
  if (index === 0 || !before || !after) return false;
  const [a, b] = [before.cased, after.cased];
  if (isLetter(b) && followsTimestamp(units, index)) return false;
  if (isNumber(a) && (isWord(b) || /^[\p{Sc}%‰°]/u.test(b))) return true;
  if (
    isWord(a) &&
    isWord(b) &&
    !isUnspaced(a) &&
    !(isLetter(b) && isUnspaced(b))
  )
    return true;
  if (isNumber(b) && /^[\p{Sc}<>≤≥±≈~]/u.test(a)) return true;
  const signed = /^[-\u2010-\u2013\u2212]$/u.test(before.raw);
  if (signed && /^[\p{N}\p{Sc}]/u.test(b) && !isWord(units[index - 2]?.cased))
    return true;
  return (
    joinsWords(units[index - 2], before, after) ||
    joinsWords(before, after, units[index + 1])
  );
}

// Case carries meaning in these units: mW and MW, Mb and MB, nm and nM.
const unitWord =
  /^(?:[kmgtpe]i?b|(?:[kmgtpe]i?)?bps|m(?:bar|w|wh|v|va|hz|j|pa|g|m|s|l|a|ah|f|h|n|t|c|ev|eq))$/u;
const unitAfterNumber =
  /^(?:[^klx]|[nuµμ](?:bar|w|wh|v|va|hz|j|pa|g|m|s|l|a|ah|f|h|n|t|c|ev|eq)|p(?:w|v|hz|j|pa|a|g|s|f|n|t|c)|cal)$/u;

function isCaseSensitiveUnit(units: TextUnit[], index: number): boolean {
  let start = index;
  let end = index + 1;
  while (start > 0 && isLetter(units[start - 1].cased)) start--;
  while (end < units.length && isLetter(units[end].cased)) end++;
  const word = units
    .slice(start, end)
    .map(({ folded }) => folded)
    .join('');
  if (unitWord.test(word)) return true;
  if (!unitAfterNumber.test(word)) return false;

  let previous = start - 1;
  if (units[previous]?.cased === '/') return true;
  if (/^[ -]$/u.test(units[previous]?.cased ?? '')) previous--;
  if (!isNumber(units[previous]?.cased)) return false;
  while (/^[\p{N}.,]/u.test(units[previous]?.cased ?? '')) previous--;
  // Skip names such as B2B, where the digit is not a measurement.
  return !isLetter(units[previous]?.cased);
}

export function createQuoteFinder(sourceText: string) {
  const source = normalise(sourceText);

  function matchesAt(start: number, quote: NormalisedText) {
    const end = start + quote.units.length;
    if (cutsToken(source.units, start) || cutsToken(source.units, end))
      return false;
    return quote.units.every(
      ({ cased, folded }, i) =>
        source.units[start + i].folded === folded &&
        (source.units[start + i].cased === cased ||
          !isCaseSensitiveUnit(source.units, start + i)),
    );
  }

  return (quoteText: string): QuotePassage | QuoteProblem => {
    const quote = normalise(quoteText);
    if (!quote.units.length) return 'quote_not_found';
    let found: number | undefined;
    // Advancing by one also counts overlapping occurrences as possible citations.
    for (
      let at = source.folded.indexOf(quote.folded);
      at >= 0;
      at = source.folded.indexOf(quote.folded, at + 1)
    ) {
      const start = source.unitAt.get(at);
      const end = source.unitAt.get(at + quote.folded.length);
      if (start === undefined || end !== start + quote.units.length) continue;
      if (!matchesAt(start, quote)) continue;
      if (found !== undefined) return 'ambiguous_quote';
      found = start;
    }
    if (found === undefined) return 'quote_not_found';
    const { start } = source.units[found];
    const { end } = source.units[found + quote.units.length - 1];
    return { text: sourceText.slice(start, end), start };
  };
}
