// Run from the repo root and pipe the synthetic vectors to the worker.
// Only aggregate metrics come back. No database, files or model downloads.
import { createLocalEmbedder } from '../packages/core/src/embed.node.ts';
globalThis.fetch = async () => {
  throw new Error('Populate MODEL_CACHE_DIR before running offline.');
};
const embed = createLocalEmbedder();
const topics = [
  [
    'Bicycle maintenance',
    'brake cables',
    'pedal bearings',
    'derailleur gears',
    'chain tension',
    'wheel spokes',
  ],
  [
    'Bakery recipes',
    'sourdough starter',
    'bread dough',
    'yeast levels',
    'flour blends',
    'oven temperature',
  ],
  [
    'Orchard care',
    'apple pruning',
    'citrus grafts',
    'pear seedlings',
    'plum trees',
    'cherry blossoms',
  ],
  [
    'Concert rehearsal',
    'brass instruments',
    'violin strings',
    'orchestra seating',
    'choral timing',
    'piano tuning',
  ],
  [
    'Pottery workshop',
    'glaze mixture',
    'clay moisture',
    'kiln temperatures',
    'ceramic handles',
    'porcelain tiles',
  ],
  [
    'Marine biology',
    'coral reefs',
    'seahorse habitat',
    'shark migrations',
    'jellyfish blooms',
    'whale songs',
  ],
  [
    'Database operations',
    'SQL queries',
    'schema upgrades',
    'transaction logs',
    'index scans',
    'table locks',
  ],
  [
    'Film production',
    'camera angles',
    'scene lighting',
    'actor schedules',
    'location permits',
    'dialogue edits',
  ],
  [
    'Soccer training',
    'penalty kicks',
    'goalkeeper drills',
    'passing practice',
    'defensive plays',
    'team formations',
  ],
  [
    'Astronomy observations',
    'lunar eclipses',
    'constellations',
    'solar flares',
    'comet orbits',
    'galaxy distances',
  ],
  [
    'Railway service',
    'locomotive brakes',
    'platform numbers',
    'track switches',
    'freight wagons',
    'passenger trains',
  ],
  [
    'Garment design',
    'fabric colors',
    'sewing patterns',
    'sleeve seams',
    'jacket buttons',
    'dress sizes',
  ],
  [
    'Museum conservation',
    'painting frames',
    'marble statues',
    'antique furniture',
    'wall murals',
    'fossil displays',
  ],
  [
    'Flight school',
    'aircraft landings',
    'pilot training',
    'altitude changes',
    'runway approaches',
    'cockpit controls',
  ],
];
const actions = ['review', 'check', 'compare', 'record', 'evaluate'];
const times = [
  'before the next session',
  'at the end of each week',
  'during the morning briefing',
  'after a change',
  'with a second observer',
];
for (const [size, count] of [
  [20, 2],
  [200, 10],
  [3500, 14],
]) {
  const rows = [];
  for (let i = 0; i < size + size / 20; i++) {
    const topic = i % count;
    const [subject, ...items] = topics[topic];
    const j = Math.floor(i / count);
    const text =
      subject +
      ' group ' +
      (Math.floor(j / 125) + 1) +
      ' should ' +
      actions[Math.floor(j / 5) % 5] +
      ' ' +
      items[j % 5] +
      ' ' +
      times[Math.floor(j / 25) % 5] +
      '.';
    rows.push({ topic, vector: await embed(text) });
  }
  console.log(JSON.stringify({ size, rows }));
}
