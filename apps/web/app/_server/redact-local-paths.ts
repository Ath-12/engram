import type { MapNote } from '../map-model';

const pathStart = String.raw`(?:file:\/{1,3}|[a-z]:[\\/]|\\\\|(?<!\/)\/(?!\/))`;
const quotedPath = new RegExp(
  String.raw`(["'\x60])${pathStart}(?:(?!\1)[^\r\n])+\1`,
  'gi',
);
const barePath = new RegExp(
  String.raw`(^|[\s(\[={])${pathStart}[^\s<>"'\x60,;|)\]}]+`,
  'gi',
);

export function redactLocalPaths(text: string) {
  return text
    .replace(quotedPath, '[local path]')
    .replace(barePath, '$1[local path]');
}

function redactCitations(references: MapNote['source_references']) {
  return references.map((ref) => ({
    ...ref,
    source_label: redactLocalPaths(ref.source_label),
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

export function redactNote<T extends MapNote>(note: T): T {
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
