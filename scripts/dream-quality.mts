// Offline fixtures for grouping. No provider, environment file or database.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createLocalEmbedder,
  embeddingModel,
} from '../packages/core/src/embed.node.ts';

const banks =
  `brake cables|derailleur pulleys|bicycle chains|pedal bearings|wheel spokes|bike saddles|gear shifters|handlebar tape
locomotive brakes|rail crossings|carriage couplings|freight wagons|train signals|platform edges|railway sleepers|track switches
runway markings|landing gear|cockpit lights|air traffic control|aircraft flaps|pilot training|taxiway closures|flight plans
passenger ferries|harbor pilots|mooring chains|ship navigation|fuel barges|port clearance|cargo cranes|dock repairs
sourdough starters|bread crusts|dough hydration|rye flour|loaf pans|yeast fermentation|oven steam|wheat gluten
cocoa beans|tempered chocolate|ganache fillings|truffle molds|cocoa butter|dark chocolate|praline centers|cacao roasting
apple pruning|pear grafts|cherry harvests|citrus trees|fruit yields|orchard pests|plum blossoms|peach seedlings
tomato seedlings|greenhouse vents|cucumber vines|hydroponic nutrients|grow lights|seed trays|indoor irrigation|lettuce roots
index scans|SQL queries|table locks|transaction logs|database replicas|schema changes|query plans|Postgres backups
browser tabs|web page caching|HTML forms|stylesheet rules|JavaScript errors|DOM events|web fonts|mobile layouts
server racks|network switches|ethernet cabling|router firmware|packet loss|switch ports|wireless access points|network latency
training batches|model weights|neural layers|learning rates|vector embeddings|validation scores|gradient updates|classifier accuracy
solar flares|lunar craters|comet tails|distant galaxies|telescope lenses|planetary orbits|star charts|asteroid belts
shutter speed|camera lenses|portrait lighting|exposure settings|tripod heads|film grain|photo prints|flash photography
dialogue cuts|film reels|storyboards|scene transitions|actor rehearsals|movie scripts|shooting schedules|stunt doubles
violin strings|orchestra seating|brass sections|conductor cues|choral scores|symphony rehearsals|cello bows|clarinet reeds
pottery wheels|ceramic glazes|kiln firing|clay moisture|porcelain tiles|stoneware bowls|earthenware handles|clay molds
sleeve seams|jacket buttons|cotton fabric|dress patterns|tailoring pins|sewing thread|shirt collars|garment sizes
coral reefs|whale migrations|shark habitats|marine algae|seahorse populations|sea turtle nests|jellyfish blooms|ocean plankton
river currents|flood plains|reservoir levels|water gauges|drainage canals|dam spillways|stream sediment|watershed runoff
penalty kicks|football pitches|goalkeeper drills|striker positions|soccer balls|midfield passes|offside calls|corner kicks
tennis serves|racket strings|clay courts|backhand shots|net height|doubles matches|baseline rallies|forehand grips
museum displays|gallery lighting|oil paintings|exhibit labels|sculpture repairs|art collections|canvas restoration|portrait frames
library loans|book shelves|catalog entries|reading rooms|lending cards|overdue books|journal subscriptions|library patrons
---
diesel injectors|car engines|exhaust pipes|spark plugs|piston rings|motor oil|engine coolant|timing belts
battery range|charging stations|electric vehicles|fast chargers|regenerative braking|lithium cells|battery packs|charging cables
rooftop panels|solar inverters|photovoltaic cells|sunlight hours|solar farms|rooftop shading|panel tilt|solar output
turbine blades|offshore winds|wind farms|rotor speed|tower vibration|wind generators|turbine bearings|gust forecasts
espresso grinders|coffee beans|milk foam|latte art|coffee roasting|brew ratios|cafe menus|espresso shots
tea leaves|oolong blends|steeping times|teapot lids|green tea|tea plantations|matcha powder|herbal infusions
grape harvests|vineyard soil|wine barrels|vine pruning|grape sugar|wine tasting|cellar temperatures|vine rows
dairy cows|milk yields|calf feeding|milking schedules|pasture grass|cattle barns|dairy herds|livestock feed
guitar pickups|amplifier gain|bass strings|fret boards|electric guitars|distortion pedals|acoustic chords|guitar tuning
audio mixing|vocal tracks|studio monitors|microphone placement|sound editing|recording booths|headphone volume|podcast audio
radio antennas|FM broadcasts|radio frequencies|signal interference|receiver tuning|transmission towers|shortwave bands|broadcast coverage
weather radar|storm warnings|rain forecasts|cloud cover|barometric pressure|hurricane paths|thunderstorm activity|snowfall totals
glacier ice|alpine snow|mountain peaks|meltwater lakes|permafrost layers|ice cores|glacier retreat|polar ice
ski slopes|snowboard bindings|ski lifts|slalom gates|ski boots|downhill races|winter resorts|avalanche patrols
swimming lanes|pool chlorine|freestyle strokes|dive starts|swim goggles|backstroke drills|pool depth|lap times
scuba tanks|diving masks|underwater breathing|wetsuit seams|dive depths|snorkel fins|scuba regulators|diver training
kitchen cabinets|floor plans|wall insulation|window frames|house renovations|floor tiles|attic space|ceiling beams
steel girders|suspension cables|bridge decks|concrete piers|traffic loads|bridge spans|road foundations|expansion joints
animal shelters|dog training|puppy food|kennel cleaning|dog leashes|canine behavior|pet adoption|rescue dogs
bird feeders|nesting boxes|feather patterns|sparrow flocks|bird calls|migratory birds|hatching dates|eagle nests
honey harvests|queen bees|bee colonies|hive frames|flower pollen|worker bees|beeswax combs|apiary inspections
wooden planks|oak furniture|chisel edges|wood glue|carpentry benches|pine boards|saw blades|cabinet joints
book chapters|author drafts|novel plots|character arcs|manuscript edits|fiction writing|literary agents|publishing contracts
news headlines|press releases|reporter interviews|newspaper columns|editorial deadlines|journalism ethics|media coverage|newsroom staff`.split(
    '\n---\n',
  );
const oddities =
  `origami sundials fossils tarot acupuncture elevators ballet confetti passports chess amber hammocks plumbing puppetry postage fireworks astrology trampolines tattoos embroidery marbles tutoring anesthesia inflation etiquette parking incense calligraphy diamonds hammam dentures hypnosis tariffs eclipses camouflage mythology vaccines payroll sauna locksmiths rainbows sushi recycling pensions dermatology puppets opera flutes diplomacy cacti toothpaste archery fencing hats archaeology perfume mosaics tents sandpaper cobwebs cosmetics umbrellas pickles tombstones stilts pottery croquet monks parachutes magnets wax crayons lattices emojis geology spoons marathons bonsai hamsters tarantulas amulets runes juggling visas murals fountains bowling braids shoelaces playgrounds census diapers cobras balloons taxidermy laundry acrobats vinegar coupons crystals sumo pirates sudoku marble waffles rental hypnotism ribbons mirrors marzipan taxes royalties tulips lottery graffiti pineapples freckles folding harmonicas harps popcorn slippers astronauts dominoes knots bagpipes kites vows hedgehogs hieroglyphics`.split(
    ' ',
  );
const contexts = [
  'before the next inspection',
  'during the summer',
  'after a sudden change',
  'with the night team',
  'in the revised budget',
  'for the public demonstration',
  'at the end of each week',
  'under local conditions',
  'in the training manual',
  'for a temporary site',
  'at our second location',
  'since the last survey',
  'during normal use',
  'without outside help',
  'for a smaller project',
  'in the latest report',
  'with a new supplier',
  'during the trial',
  'across three regions',
  'at short notice',
];
const patterns = [
  'Compare X and Y Z.',
  'Changes to X affected Y Z.',
  'The team reviewed X alongside Y Z.',
  'Check X first, then revisit Y Z.',
  'One question about X concerns Y Z.',
  'Our notes on X mention Y Z.',
  'Allow time for X as well as Y Z.',
  'We recorded issues with X and Y Z.',
  'Follow up on X before discussing Y Z.',
  'A new proposal covers X and Y Z.',
  'We need figures for X and Y Z.',
  'The checklist for X now includes Y Z.',
];
function fixture(split: number) {
  let seed = [71237, 82073][split];
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  function pick<T>(items: T[]) {
    return items[Math.floor(random() * items.length)];
  }
  const rows: { text: string; topic: number }[] = [];
  const seen = new Set<string>();
  const odd = oddities;
  const topics = banks[split].split('\n').map((t) => t.split('|'));
  function add(topic: number, count: number) {
    const items = topic < 0 ? odd : topics[topic];
    while (count > 0) {
      const x = pick(items),
        y = pick(items);
      if (x === y) continue;
      const text = pick(patterns.filter((_, i) => i % 2 === split))
        .replace('X', x)
        .replace('Y', y)
        .replace('Z', pick(contexts));
      if (seen.has(text)) continue;
      seen.add(text);
      rows.push({ text, topic });
      count--;
    }
  }
  // Uneven weights and shuffled arrivals. Reserve a separate 5% increment.
  for (const [size, start] of [
    [4000, 0],
    [200, 4000],
  ]) {
    for (let i = 0; i < topics.length; i++) {
      const cumulative = (n: number) =>
        Math.round((0.95 * size * n * (n + 7)) / (24 * 31));
      add(i, cumulative(i + 1) - cumulative(i));
    }
    add(-1, size / 20);
    for (let i = rows.length - 1; i > start; i--) {
      const j = start + Math.floor(random() * (i - start + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
  }
  return rows;
}
globalThis.fetch = async () => {
  throw new Error('Requires cached model');
};
const embed = createLocalEmbedder();
mkdirSync('.cache/grouping', { recursive: true });
const seen = new Set<string>();
for (const [split, name] of ['tune', 'holdout'].entries()) {
  const rows = fixture(split);
  for (const { text } of rows) {
    if (seen.has(text)) throw new Error('Overlapping fixtures');
    seen.add(text);
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([embeddingModel, rows]))
    .digest('hex');
  const vectors = [];
  for (const { text, topic } of rows) vectors.push([topic, await embed(text)]);
  const data = JSON.stringify({ digest, vectors });
  writeFileSync('.cache/grouping/' + name + '.json', data);
  console.log(name, digest, createHash('sha256').update(data).digest('hex'));
}
// Density stress tests only, never scored as labeled data.
const vocabulary = banks[0].split('\n').flatMap((t) => t.split('|'));
let seed = 5237;
function choose<T>(values: T[]) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return values[Math.floor((seed / 2 ** 32) * values.length)];
}
{
  const vectors = [];
  for (let i = 0; i < 4000; i++) {
    const x = choose(vocabulary);
    const text = choose(patterns)
      .replace('X', x)
      .replace('Y', choose(vocabulary))
      .replace('Z', choose(contexts));
    vectors.push(await embed(text));
  }
  writeFileSync('.cache/grouping/stress2.json', JSON.stringify(vectors));
  console.log(
    'stress2',
    createHash('sha256').update(JSON.stringify(vectors)).digest('hex'),
  );
}
