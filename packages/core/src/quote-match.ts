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

// Unit positions around timestamps such as "0:07" or "0:077 seconds".
interface TimestampEdges {
  boundaries: Set<number>;
  inside: Set<number>;
  ends: Set<number>;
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
      if (last?.cased === ' ') {
        last.end = end;
        last.raw += segment;
      } else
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

// Capitals matter: "0:15am" is a time, but "0:15Am I right" starts a sentence.
const timeOfDay = /^(?:AM|PM|[ap]\.?m)(?![\p{L}\p{N}])/u;
const clockUnit =
  /^(?:AM|PM|[ap]\.?m|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)(?![\p{L}\p{N}])/u;
const unitName =
  /^(?:(?:(?:milli|micro|nano)?seconds?|minutes?|mins?|hours?|days?|weeks?|months?|years?|decades?|percent|degrees?|hundred|thousand|(?:m|b|tr)illion|lakhs?|crores?|dozen|dollars?|cents?|euros?|pounds?|rupees?|(?:milli|centi|kilo)?met(?:er|re)s?|(?:milli|kilo)?grams?|(?:milli)?lit(?:er|re)s?|(?:kilo|mega|milli)?watts?|(?:kilo|mega|giga|tera)?(?:bytes?|bits?)|inches|foot|feet|miles?|ounces?)(?![\p{L}\p{N}])|(?:[ap]\.?m|secs?|hrs?)(?![\p{L}\p{N}]))/iu;
const unitSymbol =
  /^(?:[%‰°]|(?:[mnuµμ]?s|h|[cmknuµμ]?m|[mknuµμ]?g|m[lL]|[lLWA]|[mkMG]W|[mk]?V|m[AM]|[kMG]?Hz|[kKMGT]i?[bB]|[kKMGT]?bps|lbs?|oz|ft|mi|mph|px)(?![\p{L}\p{N}]))/u;

function textFrom(units: TextUnit[], index: number): string {
  return units
    .slice(index, index + 14)
    .map(({ cased }) => cased)
    .join('');
}

// "1 second" stays singular, so "1 secondso it goes" ends before "so".
const spokenPart = (unit: string) =>
  `(?:(1) ${unit}|((?!1 )\\d{1,3}) ${unit}s)`;
const spokenLabel = new RegExp(
  `^ ?(?:${spokenPart('hour')}(?:,? (?=\\d))?)?` +
    `(?:${spokenPart('minute')}(?:,? (?=\\d))?)?` +
    `(?:${spokenPart('second')})?`,
  'iu',
);

// Reads a spoken label such as "1 minute, 2 seconds" and returns its length.
// The label must add up to the timestamp, so a real duration is not swallowed.
function spokenLabelLength(text: string, time: string): number {
  const total = time
    .split(':')
    .reduce((sum, part) => sum * 60 + Number(part), 0);
  const match = spokenLabel.exec(text);
  if (!match) return 0;
  const [oneHour, hours, oneMinute, minutes, oneSecond, seconds] =
    match.slice(1);
  const parts = [oneHour ?? hours, oneMinute ?? minutes, oneSecond ?? seconds];
  if (parts.every((part) => part === undefined)) return 0;
  const spoken = parts.reduce((sum, part) => sum * 60 + Number(part ?? 0), 0);
  return spoken === total ? match[0].length : 0;
}

// Pasted transcripts attach timestamps to words, as in "it0:15Next".
function findTimestampEdges(units: TextUnit[]): TimestampEdges {
  const edges: TimestampEdges = {
    boundaries: new Set(),
    inside: new Set(),
    ends: new Set(),
  };
  const offsets = new Map<number, number>();
  let text = '';
  for (const [index, { cased }] of units.entries()) {
    offsets.set(text.length, index);
    text += cased;
  }
  offsets.set(text.length, units.length);

  // The lookahead also finds "0:15" in "20240:15" when its label confirms it.
  for (const { index: at, 1: time } of text.matchAll(
    /(?=(\d{1,3}(?::[0-5]\d){1,2}))/gu,
  )) {
    const start = offsets.get(at)!;
    const end = offsets.get(at + time.length)!;
    const label = spokenLabelLength(text.slice(at + time.length), time);
    if (label) {
      const labelEnd = offsets.get(at + time.length + label);
      if (labelEnd === undefined) continue;
      edges.boundaries.add(start).add(labelEnd);
      for (let i = start + 1; i < labelEnd; i++) edges.inside.add(i);
      continue;
    }
    edges.ends.add(end);
    // Names such as B12 and dates such as 01T12:15 are not separate words.
    const previous = text.slice(Math.max(0, at - 16), at);
    if (
      /(?:\p{L}\p{M}*){2}$|\p{No}$|(?<![\p{L}\p{M}\p{N}])[Iia]$/u.test(previous)
    )
      edges.boundaries.add(start);
    const next = textFrom(units, end);
    if (/^[\p{L}\p{Sc}]/u.test(next) && !clockUnit.test(next))
      edges.boundaries.add(end);
  }
  return edges;
}

// A number and its unit form one measurement, even with a space between them.
function cutsMeasurement(
  units: TextUnit[],
  index: number,
  { ends }: TimestampEdges,
): boolean {
  const space = units[index].cased === ' ' ? index : index - 1;
  if (units[space].cased !== ' ' || !isNumber(units[space - 1]?.cased))
    return false;
  const next = textFrom(units, space + 1);
  const newLine = /[\r\n]/u.test(units[space].raw);
  if (ends.has(space)) {
    // A transcript timestamp can precede an ordinary word such as "days".
    if (newLine) return false;
    return (index === space ? clockUnit : timeOfDay).test(next);
  }
  // Wrapped text continues in lower case. A capital starts a new sentence.
  if (newLine && !/^\p{Ll}/u.test(next)) return false;
  return unitName.test(next) || unitSymbol.test(next);
}

// A boundary inside a word or number can hide a negation, sign, digit or unit.
function cutsToken(
  units: TextUnit[],
  index: number,
  edges: TimestampEdges,
): boolean {
  const before = units.at(index - 1);
  const after = units.at(index);
  if (index === 0 || !before || !after) return false;
  const [a, b] = [before.cased, after.cased];
  if (edges.boundaries.has(index)) return false;
  if (edges.inside.has(index) || cutsMeasurement(units, index, edges))
    return true;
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
  // "agreed--7 people" uses a typed dash, not a minus sign.
  const typedDash =
    units[index - 2]?.raw === '-' && isLetter(units[index - 3]?.cased);
  if (
    signed &&
    !typedDash &&
    /^[\p{N}\p{Sc}]/u.test(b) &&
    !isWord(units[index - 2]?.cased)
  )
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
  const edges = findTimestampEdges(source.units);

  function matchesAt(start: number, quote: NormalisedText) {
    const end = start + quote.units.length;
    if (
      cutsToken(source.units, start, edges) ||
      cutsToken(source.units, end, edges)
    )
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
