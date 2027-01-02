import 'server-only';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  createIngestPool,
  listBrains,
  displayBrainNames,
  getGalaxyNote,
  getMapNote,
  loadGalaxyLabelTexts,
  loadMainBrainExamples,
  loadMainBrainGalaxy,
  loadMainBrainLinks,
  locateNotes,
  loadBrainMap,
  listLibraryFiles,
  loadFileNotes,
  loadTopicLinks,
  loadBrainExamples,
  loadMapLabelTexts,
  searchMemory,
} from '@engram/core';
import { maxQueryLength, type DashboardResult } from '../search-model';
import { SearchRequestError } from './search-request';
import bundledPresets from './demo-presets.json';
import {
  mapTitleExcerpt,
  redactLocalPaths,
  redactNote,
  safeMapSourceLabel,
} from './redact-local-paths';

type Preset = { query: string; vector: number[] };
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
let runtime: ReturnType<typeof configureLibrary> | undefined;

function configureLibrary() {
  const mode = process.env.ENGRAM_WEB_MODE ?? 'demo';
  if (mode !== 'private' && mode !== 'demo')
    throw new Error('Invalid web mode.');
  const connectionString =
    mode === 'private'
      ? process.env.DATABASE_URL
      : process.env.ENGRAM_DEMO_DATABASE_URL;
  const url = URL.parse(connectionString ?? '');
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.username !== (mode === 'private' ? 'engram_app' : 'engram_demo_web') ||
    (mode === 'demo' && url.pathname !== '/engram_demo')
  ) {
    throw new Error('A pooled runtime connection is required.');
  }
  const presetFile = process.env.ENGRAM_DEMO_PRESETS_FILE;

  const pool = createIngestPool({ DATABASE_URL: connectionString });
  pool.on('error', () =>
    console.error('Engram web database connection failed.'),
  );
  let presets: Preset[] | undefined;
  return {
    mode,
    pool,
    async presets() {
      if (mode === 'private') return [];
      if (presets) return presets;
      const data: unknown = presetFile
        ? JSON.parse(await readFile(presetFile, 'utf8'))
        : bundledPresets;
      if (
        !Array.isArray(data) ||
        !data.length ||
        data.length > 20 ||
        !data.every(isPreset)
      ) {
        throw new Error('Invalid demo presets.');
      }
      if (
        new Set(data.map(({ query }) => query.toLowerCase())).size !==
        data.length
      ) {
        throw new Error('Duplicate demo presets.');
      }
      presets = data;
      return presets;
    },
  };
}

function isPreset(value: unknown): value is Preset {
  const item = value as Partial<Preset> | null;
  return (
    !!item &&
    typeof item.query === 'string' &&
    item.query === item.query.trim() &&
    item.query.length > 0 &&
    item.query.length <= maxQueryLength &&
    Array.isArray(item.vector) &&
    item.vector.length === 384 &&
    item.vector.every(
      (axis) => typeof axis === 'number' && Number.isFinite(axis),
    ) &&
    Math.abs(Math.hypot(...item.vector) - 1) < 0.001
  );
}

function library(host: string | null) {
  if (
    process.env.ENGRAM_WEB_MODE === 'private' &&
    !loopbackHost.test(host ?? '')
  ) {
    throw new SearchRequestError(
      403,
      'The private dashboard is available on this machine only.',
    );
  }
  runtime ??= configureLibrary();
  return runtime;
}

export async function loadDashboard(host: string | null) {
  const { mode, pool, presets } = library(host);
  const galaxy = await loadMainBrainGalaxy({ pool });
  if (galaxy)
    return {
      brains: galaxy.map(({ id, name, note_count }) => ({
        id,
        name: redactLocalPaths(name),
        searchable_note_count: note_count,
      })),
      main: true,
      demo: mode === 'demo',
      samples: (await presets()).map(({ query }) => query),
    };
  const [brains, samples] = await Promise.all([loadBrains(pool), presets()]);
  const display = await displayBrainNames(
    brains.map((b) => b.name),
    { pool },
  );
  return {
    brains: brains.map((brain) => ({
      ...brain,
      name: redactLocalPaths(display(brain.name)),
    })),
    main: false,
    demo: mode === 'demo',
    samples: samples.map(({ query }) => query),
  };
}

async function loadBrains(pool: ReturnType<typeof createIngestPool>) {
  const brains = [];
  let cursor: string | undefined;
  do {
    const page = await listBrains({ cursor, limit: 100 }, { pool });
    brains.push(...page.brains);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return brains;
}

export async function searchDashboard(
  query: string,
  host: string | null,
): Promise<DashboardResult> {
  const { mode, pool, presets } = library(host);
  const preset =
    mode === 'demo'
      ? (await presets()).find(
          (item) => item.query.toLowerCase() === query.toLowerCase(),
        )
      : undefined;
  if (mode === 'demo' && !preset) {
    throw new SearchRequestError(
      400,
      'Choose a sample query to search the demo library.',
    );
  }
  const { brain, route, notes, proof, empty_reason } = preset
    ? await searchMemory(
        { query: preset.query },
        { pool, readOnly: true, embed: async () => preset.vector },
      )
    : await searchMemory({ query }, { pool });
  const place = await placeNotes(notes, pool, brain ? [brain.name] : []);
  return {
    brain: brain && { ...brain, name: place.brainName(brain.name) },
    route,
    notes: notes.map((note) => place(redactNote(note))),
    proof,
    ...(empty_reason ? { empty_reason: redactLocalPaths(empty_reason) } : {}),
  };
}

/**
 * Says for each note where the galaxy draws it: in a main brain and a group, or
 * in a brain of the dream when there are no main brains.
 */
async function placeNotes(
  notes: readonly { id: string; brain_name: string }[],
  pool: ReturnType<typeof createIngestPool>,
  otherNames: string[] = [],
) {
  const places = await locateNotes(
    notes.map(({ id }) => id),
    { pool },
  );
  const display = await displayBrainNames(
    places ? otherNames : [...notes.map((n) => n.brain_name), ...otherNames],
    { pool },
  );
  const brainName = (name: string) => redactLocalPaths(display(name));
  function place<
    T extends { id: string; brain_id: string; brain_name: string },
  >(note: T): T & { group?: string } {
    const found = places?.get(note.id);
    return found
      ? {
          ...note,
          brain_id: found.brain.id,
          brain_name: redactLocalPaths(found.brain.name),
          group: safeMapSourceLabel(found.group),
        }
      : { ...note, brain_name: brainName(note.brain_name) };
  }
  return Object.assign(place, { brainName });
}

/** A project is known by its label, which may hold a local path. */
const groupId = (id: string) =>
  id.startsWith('label:')
    ? createHash('sha256').update(id).digest('hex').slice(0, 32)
    : id;

export async function loadMapDashboard(host: string | null) {
  const { pool, mode, presets } = library(host);
  const shared = Promise.all([listLibraryFiles({ pool }), presets()]);
  // A failure is reported by the await below.
  shared.catch(() => {});
  const galaxy = await loadMainBrainGalaxy({ pool });
  const [points, links] = galaxy
    ? [[], await loadMainBrainLinks({ pool })]
    : await Promise.all([loadBrainMap({ pool }), loadTopicLinks({ pool })]);
  const [files, samples] = await shared;
  const display = await displayBrainNames(
    [...new Set(points.map((p) => p.brain_name))],
    { pool },
  );
  return {
    links,
    main: galaxy?.map(({ groups, ...brain }) => ({
      ...brain,
      name: redactLocalPaths(brain.name),
      groups: groups.map((group) => ({
        ...group,
        id: groupId(group.id),
        name: safeMapSourceLabel(group.name),
      })),
    })),
    files: files.map((file) => ({
      ...file,
      label: safeMapSourceLabel(file.label),
    })),
    points: points.map((point) => ({
      ...point,
      brain_name: redactLocalPaths(display(point.brain_name)),
      sources: point.sources.map(({ id, label }) => ({
        id,
        label: safeMapSourceLabel(label),
      })),
    })),
    demo: mode === 'demo',
    samples: samples.map(({ query }) => query),
  };
}

export async function inspectMapNote(noteId: string, host: string | null) {
  const { pool } = library(host);
  const note =
    (await getMapNote(noteId, { pool })) ??
    // A note that is newer than the last dream is only in the main brains.
    (await getGalaxyNote(noteId, { pool }));
  return note && redactNote(note);
}

export async function mapSourceLabels(
  brainId: string,
  sourceId: string,
  noteIds: string[],
  host: string | null,
) {
  const { pool } = library(host);
  return labelTitles(
    await loadMapLabelTexts(brainId, sourceId, noteIds, { pool }),
  );
}

export async function galaxyNoteLabels(noteIds: string[], host: string | null) {
  const { pool } = library(host);
  return labelTitles(await loadGalaxyLabelTexts(noteIds, { pool }));
}

function labelTitles(texts: { id: string; text: string }[]) {
  return texts.map(({ id, text }) => ({
    noteId: id,
    label: mapTitleExcerpt(text),
  }));
}

export async function inspectLibraryFile(fileId: string, host: string | null) {
  const { pool } = library(host);
  const notes = await loadFileNotes(fileId, { pool });
  const place = await placeNotes(notes, pool);
  return notes.map((note) => place(redactNote(note)));
}

export async function inspectBrain(brainId: string, host: string | null) {
  const { pool } = library(host);
  const notes =
    (await loadMainBrainExamples(brainId, { pool })) ??
    (await loadBrainExamples(brainId, { pool }));
  return notes.map(({ id, text }) => ({
    id,
    text: redactLocalPaths(text),
  }));
}
