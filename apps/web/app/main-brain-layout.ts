import type { GalaxyBrain } from '@engram/core';
import {
  brainCenters,
  brainRadius,
  looseBand,
  outerRadius,
  shellCenters,
} from './galaxy-layout';
import { colorPicker, type MapBrain, type MapPoint } from './map-model';

type Spot = [number, number, number];

/** A fixed place in a ball of radius 1 that depends on the note ID alone. */
export function noteSpot(noteId: string): Spot {
  let seed = 2166136261;
  for (const char of noteId)
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
  const z = 1 - 2 * random();
  const angle = Math.PI * 2 * random();
  const size = Math.cbrt(random());
  const flat = Math.sqrt(1 - z * z) * size;
  return [flat * Math.cos(angle), flat * Math.sin(angle), z * size];
}

// Stored positions keep related notes near each other. Mixing in the fixed
// place of each note separates those that the dream put on one spot.
function groupSpots(notes: GalaxyBrain['groups'][number]['notes']): Spot[] {
  const stored = notes.flatMap(({ at }) => (at ? [at] : []));
  const middle = [0, 1, 2].map(
    (axis) => stored.reduce((sum, at) => sum + at[axis], 0) / stored.length,
  );
  const extent = Math.max(
    0.001,
    ...stored.map((at) => Math.hypot(...at.map((v, i) => v - middle[i]))),
  );
  return notes.map(({ id, at }) => {
    const spot = noteSpot(id);
    return at
      ? (spot.map(
          (v, i) => 0.55 * ((at[i] - middle[i]) / extent) + 0.45 * v,
        ) as Spot)
      : spot;
  });
}

const directions = Array.from({ length: 48 }, (_, i): Spot => {
  const y = 1 - (2 * (i + 0.5)) / 48;
  const angle = i * 2.399963229728653;
  const flat = Math.sqrt(1 - y * y);
  return [flat * Math.cos(angle), y, flat * Math.sin(angle)];
});

/** Separate balls around the first one. The first should be the largest. */
function packBalls(radii: readonly number[]) {
  const placed: { at: Spot; radius: number }[] = [];
  for (const radius of radii) {
    let best: Spot = [0, 0, 0];
    let score = Infinity;
    if (placed.length)
      for (const direction of directions) {
        // Walk outwards until the ball touches nothing.
        const blocked = placed
          .flatMap(({ at, radius: other }) => {
            const along = at.reduce((sum, v, i) => sum + v * direction[i], 0);
            const reach = radius + other + 0.3;
            const half = reach ** 2 - (Math.hypot(...at) ** 2 - along ** 2);
            return half > 0
              ? [[along - Math.sqrt(half), along + Math.sqrt(half)]]
              : [];
          })
          .sort((a, b) => a[0] - b[0]);
        let distance = 0;
        for (const [from, to] of blocked)
          if (from <= distance) distance = Math.max(distance, to);
          else break;
        // Balls beside each other are easier to read than behind each other.
        const cost = distance * (1 + 0.6 * Math.abs(direction[2]));
        if (cost < score) {
          score = cost;
          best = direction.map((v) => v * distance) as Spot;
        }
      }
    placed.push({ at: best, radius });
  }
  return placed;
}

/**
 * A person has few main brains, so there is room for larger clusters than the
 * dream gets. They grow until two of them nearly touch.
 */
function spareRoom(
  clusters: readonly { id: string; size: number }[],
  centers: ReturnType<typeof brainCenters>,
) {
  let room = 1.6;
  clusters.forEach((a, i) => {
    for (const b of clusters.slice(i + 1)) {
      const from = centers.get(a.id)!;
      const to = centers.get(b.id)!;
      const gap = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
      room = Math.min(
        room,
        (0.85 * gap) / (brainRadius(a.size) + brainRadius(b.size)),
      );
    }
  });
  return room;
}

/**
 * Places main brains, their groups and notes for display only. An empty brain
 * keeps its place in the list and gets no points.
 */
export function layoutMainBrains(galaxy: readonly GalaxyBrain[]): MapBrain[] {
  const clusters = galaxy
    .filter(({ unsorted, note_count }) => !unsorted && note_count)
    .map(({ id, note_count }) => ({ id, size: note_count }));
  // Stars fade with distance, so the largest clusters stand in front.
  const centers = brainCenters(
    clusters,
    shellCenters(clusters.length).sort((a, b) => b.z - a.z),
  );
  const enlarge = spareRoom(clusters, centers);
  const pickColor = colorPicker();
  const brains = galaxy.map((brain) => {
    const { id, name, unsorted, groups } = brain;
    const belongs = new Map<string, MapPoint['sources']>();
    for (const { id, name, notes, also } of groups)
      for (const noteId of [...notes.map((note) => note.id), ...also])
        belongs.set(noteId, [
          ...(belongs.get(noteId) ?? []),
          { id, label: name },
        ]);
    const drawn = groups.filter(({ notes }) => notes.length);
    const balls = new Map<string, { at: Spot; radius: number }>();
    const center = centers.get(id);
    if (center) {
      const sized = [...drawn].sort(
        (a, b) => b.notes.length - a.notes.length || (a.id < b.id ? -1 : 1),
      );
      const packed = packBalls(
        sized.map(({ notes }) => 0.4 + Math.cbrt(notes.length)),
      );
      const scale =
        (enlarge * brainRadius(brain.note_count)) /
        Math.max(...packed.map(({ at, radius }) => Math.hypot(...at) + radius));
      sized.forEach((group, i) => {
        const { at, radius } = packed[i];
        balls.set(group.id, {
          at: [
            center.x + at[0] * scale,
            center.y + at[1] * scale,
            center.z + at[2] * scale,
          ],
          radius: radius * scale,
        });
      });
    }
    const sources = groups.map((group) => {
      const ball = balls.get(group.id);
      const spots = ball ? groupSpots(group.notes) : [];
      return {
        id: group.id,
        label: group.name,
        center: ball?.at ?? ([0, 0, 0] as Spot),
        also: group.also,
        notes: group.notes.map(({ id: note_id, recent }, i): MapPoint => ({
          note_id,
          brain_id: id,
          brain_name: name,
          x: ball ? ball.at[0] + spots[i][0] * ball.radius : 0,
          y: ball ? ball.at[1] + spots[i][1] * ball.radius : 0,
          z: ball ? ball.at[2] + spots[i][2] * ball.radius : 0,
          ...(recent && { recent }),
          primary_source_id: group.id,
          sources: belongs.get(note_id)!,
        })),
      };
    });
    return { id, name, unsorted, color: pickColor(id), sources };
  });

  const clustered = brains
    .filter(({ unsorted }) => !unsorted)
    .flatMap(({ sources }) => sources.flatMap(({ notes }) => notes));
  return brains.map(({ sources, ...brain }) => {
    if (brain.unsorted) {
      // The notes of one group stand next to each other in the band.
      const band = looseBand(
        sources.flatMap(({ notes }) =>
          [...notes].sort((a, b) => (a.note_id < b.note_id ? -1 : 1)),
        ),
        outerRadius(clustered),
      );
      const placed = new Map(band.map((point) => [point.note_id, point]));
      for (const source of sources)
        source.notes = source.notes.map((p) => placed.get(p.note_id)!);
    }
    const points = sources.flatMap(({ notes }) => notes);
    const byId = new Map(points.map((point) => [point.note_id, point]));
    return {
      ...brain,
      points,
      sources: sources.map(({ also, center, ...source }) => {
        const additional = also.map((id) => byId.get(id)!);
        // A band has no ball, and neither has a group whose notes are all
        // drawn in others. Their name stands in the middle of the notes.
        const own = source.notes.length ? source.notes : additional;
        const middle = (axis: 'x' | 'y' | 'z') =>
          own.reduce((sum, point) => sum + point[axis] / own.length, 0);
        return {
          ...source,
          additional,
          center:
            source.notes.length && !brain.unsorted
              ? center
              : ([middle('x'), middle('y'), middle('z')] as Spot),
        };
      }),
    };
  });
}
