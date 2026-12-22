import type { MapNote } from '../map-model';

const pathStart = String.raw`(?:file:\/{1,3}|[a-z]:[\\/]|\\\\|(?<!\/)\/(?!\/))`;
const quotedPath = new RegExp(
  String.raw`(["'\x60])${pathStart}(?:(?!\1)[^\r\n])+\1`,
  'gi',
);
const barePath = new RegExp(
  String.raw`(^|[\s(\[={:])${pathStart}[^\s<>"'\x60,;|)\]}]+`,
  'gi',
);

function loneSlashWord(path: string) {
  return /^\/[^/\\\s]+$/u.test(path) && !/\.[\p{L}\p{N}]/u.test(path);
}

export function redactLocalPaths(text: string) {
  return text
    .replace(quotedPath, (match) =>
      loneSlashWord(match.slice(1, -1)) ? match : '(local file)',
    )
    .replace(barePath, (match, prefix: string) =>
      loneSlashWord(match.slice(prefix.length))
        ? match
        : prefix + '(local file)',
    );
}

export function safeMapSourceLabel(label: string) {
  const cleaned = redactLocalPaths(label);
  return cleaned === label ? label : '(local file)';
}

export function mapTitleExcerpt(text: string) {
  const words = [...redactLocalPaths(text).trim().replace(/\s+/g, ' ')];
  return words.length <= 60
    ? words.join('')
    : words.slice(0, 59).join('').trimEnd() + '…';
}

function redactCitations(references: MapNote['source_references']) {
  return references.map((ref) => ({
    ...ref,
    source_label: safeMapSourceLabel(ref.source_label),
    locator: {
      ...ref.locator,
      ...(ref.locator.heading && {
        heading: redactLocalPaths(ref.locator.heading),
      }),
      ...(ref.locator.manual_locator && {
        manual_locator: redactLocalPaths(ref.locator.manual_locator),
      }),
    },
  }));
}

export function redactNote<
  T extends Pick<MapNote, 'text' | 'source_references' | 'open_contradictions'>,
>(note: T): T {
  return {
    ...note,
    text: redactLocalPaths(note.text),
    source_references: redactCitations(note.source_references),
    open_contradictions: note.open_contradictions.map((flag) => ({
      ...flag,
      ...(flag.rationale && { rationale: redactLocalPaths(flag.rationale) }),
      ...(flag.other_claim && {
        other_claim: {
          ...flag.other_claim,
          text: redactLocalPaths(flag.other_claim.text),
          source_references: redactCitations(
            flag.other_claim.source_references,
          ),
        },
      }),
    })),
  };
}
