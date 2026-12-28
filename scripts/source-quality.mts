// New source-aware fixtures, independent of the contest and first preview fixtures.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createLocalEmbedder,
  embeddingModel,
} from '../packages/core/src/embed.node.ts';

const subjects = [
  `soil acidity|clover roots|compost turnover|mulch depth|crop rotation|nutrient uptake|fertilizer runoff|nitrogen fixation|earthworm counts|tillage damage|seed germination|cover crops|soil microbes|leaf litter|root growth|weeds
choir auditions|vocal exercises|soprano range|choral harmonies|breathing technique|singing lessons|pitch matching|tenor parts|sheet music|choir rehearsal|vowel formation|mezzo voices|conductor signals|vocal strain|concert programs|alto entrances
mineral veins|rock fractures|limestone layers|basalt samples|crystal structures|sediment beds|fault lines|sandstone cliffs|mantle convection|tectonic plates|volcanic ash|igneous rocks|seismic activity|granite deposits|lava flows|geological maps
court hearings|trial evidence|jury selection|witness statements|legal filings|appeals|defense counsel|judicial orders|civil lawsuits|settlement terms|court records|hearing dates|trial procedure|legal aid|judges|verdicts
ocean salinity|tidal cycles|wave height|coastal erosion|deep currents|beach profiles|seawater temperatures|salt marshes|tide pools|ocean circulation|offshore swells|estuary depth|coral bleaching|sediment transport|reefs|shorelines
carriage wheels|rail corridors|train timetables|ticket machines|station staff|track alignment|locomotive fuel|passenger delays|rail service|platform transfers|freight trains|railway bridges|train depots|signal boxes|express fares|tunnel clearance
font weights|letter spacing|typefaces|line breaks|page margins|print proofs|header sizes|paragraph styles|serif fonts|ink density|book layouts|capital letters|typesetting tools|kerning|headline alignment|glyph shapes
bee colonies|pollinator visits|nectar collection|hive inspections|honey extraction|queen cells|worker bees|pollen loads|beekeeper tools|larval stages|hive frames|swarm behavior|wax production|bee stings|drone numbers|apiary equipment
ballet shoes|dance choreography|studio mirrors|pirouettes|dancer balance|ballet company|stage blocking|dance classes|foot positions|barre practice|leaps|partner lifts|dance sequences|performance costumes|rehearsal injuries|pointe work
building permits|house insulation|roof beams|attic ventilation|window seals|construction crews|timber frames|drywall installation|floor plans|foundation cracks|wall studs|renovation budgets|door frames|residential codes|ceiling height|building inspections
weather forecasts|air pressure|storm warnings|wind direction|rainfall totals|cloud patterns|tropical cyclones|snow accumulation|atmospheric models|thunderstorms|heat waves|weather stations|cold fronts|hurricane tracks|fog formation|dew point
cocoa powder|chocolate tempering|truffle fillings|confectionery molds|ganache texture|cacao pods|candy bars|caramel centers|cocoa butter|chocolate chips|praline recipes|bean roasting|cacao harvest|milk chocolate|bonbons|bitter flavors
welding rods|steel plates|arc length|weld quality|joint penetration|metal fabrication|soldering tools|torch temperatures|filler wire|welding helmets|electrode angles|shielding gas|weld seams|heat distortion|metal joints|molten steel
piano keys|pedal timing|keyboard scales|chord inversions|piano tuning|arpeggios|concert pianists|recital pieces|finger exercises|piano lessons|melody lines|octave jumps|practice tempos|sonatas|piano strings|metronome settings
orchard pests|fruit trees|pear varieties|apple harvest|grafting methods|pruning cuts|plum blossoms|citrus yields|tree spacing|peach pits|orchard irrigation|cherry picking|fruit storage|apple cultivars|branch growth|rootstocks
racing lanes|pool depth|water polo|swim caps|freestyle technique|diving boards|lap times|pool filtration|backstroke starts|swimmer endurance|butterfly strokes|swimming goggles|aquatic centers|lane ropes|flip turns|breaststroke drills
warehouse shelves|order picking|packing stations|inventory audits|shipment delays|barcode scans|storage bins|supply chains|stock counts|loading docks|pallet sizes|freight invoices|delivery routes|warehouse layouts|return shipments|forklift traffic
dinosaur fossils|ancient bones|prehistoric footprints|fossil sites|excavation tools|extinct species|Jurassic layers|skeleton mounts|preserved teeth|museum specimens|paleontology digs|dinosaur eggs|bone fragments|fossil reconstruction|Triassic reptiles|ancient mammals
garden ponds|pond filters|water lilies|goldfish feeding|koi health|algae blooms|aquatic plants|pond liners|fish stocking|gravel beds|pond circulation|duckweed growth|fish waste|water clarity|oxygen pumps|pond maintenance
battery capacity|charging cables|electric cars|range estimates|vehicle charging|lithium cells|regenerative braking|battery packs|charging times|motor efficiency|electric buses|battery recycling|fast chargers|charging ports|driving range|cell voltage
poetry readings|rhyming patterns|verse length|sonnet structure|poetic imagery|lyric poetry|stanza breaks|blank verse|syllable counts|poem titles|meter changes|free verse|poetry collections|alliteration|rhyme schemes|literary devices
tea plantations|steeping times|teapot shapes|oolong leaves|tea tasters|green tea|brewing temperatures|matcha grades|tea ceremonies|herbal infusions|tea harvests|black tea|leaf oxidation|tea blends|loose leaves|teacups
satellite orbits|rocket engines|space missions|launch windows|payload mass|lunar landings|orbital debris|spacecraft design|astronaut training|mission control|fuel tanks|rocket stages|space stations|satellite imagery|reentry heat|flight trajectories
fabric dyeing|cotton fibers|silk threads|loom tension|woven patterns|wool yarn|textile mills|linen samples|weaving techniques|dyestuffs|fabric swatches|warp threads|textile design|cloth production|natural dyes|spinning wheels`,
  `runway markings|cockpit displays|landing gear|aircraft engines|pilot licensing|airport security|flight attendants|airline schedules|takeoff speeds|air traffic control|wing lift|airport terminals|flight simulators|pilot briefings|jet fuel|aircraft maintenance
bridge pillars|suspension cables|concrete spans|deck repairs|traffic loads|pedestrian crossings|bridge design|steel trusses|river crossings|bridge vibration|expansion joints|road closures|viaducts|load testing|bridge supports|girder spacing
seabird nests|bird migration|hummingbird feeders|wing feathers|sparrow populations|bird watching|nesting sites|eagle sightings|songbird calls|avian habitats|bird banding|flight patterns|duck flocks|bird songs|hatchlings|shorebirds
table reservations|restaurant menus|dining service|kitchen staffing|meal prices|food preparation|restaurant reviews|waiter tips|customer orders|buffet service|lunch specials|restaurant kitchens|guest complaints|chef training|catering costs|dinner rush
optical lenses|laser beams|light refraction|prism angles|focal lengths|mirror alignment|photon emission|visible spectra|optical fibers|diffraction patterns|light waves|image magnification|lens coatings|light polarization|reflection angles|beam intensity
snowboard bindings|ski lifts|mountain resorts|slalom gates|ski boots|downhill races|winter sports|ski trails|snowboard tricks|avalanche forecasts|slope conditions|ski patrol|alpine skiing|snow groomers|ski poles|ski lessons
audio recordings|sound mixing|microphone placement|studio acoustics|speaker volume|vocal tracks|background noise|music production|audio editing|headphone levels|mixing consoles|sound effects|stereo channels|audio compression|recording sessions|sound engineers
newspaper headlines|press releases|reporter interviews|news coverage|editorial deadlines|media ethics|newsroom staffing|investigative journalism|article drafts|news sources|print circulation|breaking news|journalist training|press conferences|front pages|news agencies
watercolor washes|canvas preparation|paint pigments|brush strokes|oil painting|portrait sketches|color palettes|art studios|acrylic layers|painting techniques|landscape composition|easel height|paint mixing|pastel shading|art exhibits|painter tools
factory robots|robot arms|motion sensors|automated assembly|gripper strength|robot navigation|industrial automation|servo motors|robotic control|sensor calibration|machine vision|robot joints|actuator speed|mobile robots|robotics competitions|robot programming
pasture rotation|dairy farms|milk production|cattle feed|calf growth|barn ventilation|milking equipment|dairy breeds|cow health|livestock nutrition|herd size|grazing pressure|milk quality|cattle shelters|dairy herds|livestock markets
glacier movement|ice sheets|polar expeditions|frozen lakes|Arctic temperatures|ice cores|permafrost thaw|glacial valleys|sea ice|iceberg tracking|Antarctic research|snow layers|glacier retreat|polar climate|meltwater flow|ice thickness
window gardens|greenhouse humidity|indoor plants|potting mixes|succulent care|flower pots|seed trays|plant cuttings|grow lights|greenhouse vents|indoor watering|houseplant pests|hanging baskets|seedling growth|root pruning|indoor compost
library books|reading rooms|catalog records|loan renewals|library branches|book returns|reference desks|librarian training|digital archives|public libraries|journal subscriptions|shelf labels|library cards|book donations|reading clubs|overdue fines
soccer tactics|goalkeeper drills|team formations|penalty kicks|midfield passes|football stadiums|soccer leagues|corner kicks|offside calls|match officials|striker training|football boots|ball possession|player transfers|soccer fans|defensive lines
voltage regulators|circuit diagrams|resistor values|capacitor ratings|power supplies|transistor switches|electrical wiring|circuit boards|electronic components|signal amplifiers|diode testing|ground connections|current flow|electrical faults|fuse ratings|multimeter readings
mountain trails|hiking boots|camping equipment|backpack weight|trail maps|campsite selection|trekking poles|summit routes|hiking guides|tent designs|wilderness permits|trail markers|mountain shelters|backpacking trips|camp stoves|walking paths
ceramic plates|pottery wheels|glaze colors|kiln firing|clay consistency|porcelain bowls|stoneware mugs|pottery classes|earthenware pots|ceramic tiles|clay sculptures|firing temperatures|pottery designs|ceramic molds|clay preparation|glazing techniques
whale migration|dolphin sounds|marine mammals|seal habitats|whale watching|orca populations|dolphin pods|marine conservation|seal pups|whale songs|marine surveys|dolphin behavior|porpoise sightings|whale breeding|underwater noise|marine sanctuaries
trumpet valves|trombone slides|brass bands|orchestra seating|horn players|brass instruments|tuba parts|mouthpiece sizes|band rehearsals|wind ensembles|trumpet solos|horn sections|concert bands|musical scores|instrument repairs|brass tuning
garlic cloves|soup broth|spice blends|vegetable stock|cooking times|onion slices|simmering temperatures|soup recipes|seasoning levels|chopped herbs|stock pots|soup bowls|kitchen knives|noodle soups|broth flavor|recipe testing
bicycle chains|pedal bearings|bike lanes|cycling helmets|brake cables|gear ratios|bicycle frames|tire pressure|handlebar grips|cycling races|wheel spokes|bike repairs|saddle height|mountain bikes|road cycling|bicycle tires
timber grain|saw blades|wooden furniture|carpentry tools|cabinet doors|wood joints|furniture design|oak boards|wood carving|chisel sharpening|sanding techniques|wood glue|workbench height|woodworking plans|varnish coats|drawer handles
ancient temples|archaeological sites|stone inscriptions|burial chambers|historical artifacts|excavation teams|ancient settlements|ruined cities|archaeology surveys|pottery shards|tomb paintings|bronze tools|ancient trade|excavated ruins|artifact preservation|archaeological dating`,
];
const oddities = [
  `origami tarot chess acupuncture eczema puppetry confetti amber locksmiths postage tattoos sumo popcorn vaccines fencing diapers slippers perfume archery ballet crutches auction visas diplomacy hypnotherapy etymology jukeboxes hamsters carnival chewing parachutes stamps balloons fables quilts fireworks luggage freckles envelopes sponges sundials curses embroidery marathons umbrellas statues wigs vinegar etiquette coupons incense pensions bacteria detergent squirrels tulips juggling earrings octopus jewelry shampoo otters dentures celery anklets yogurt owls cabbages passports harpoons emails pajamas whales turnips riddles parrots zombies doodles vitamins mannequins mangoes faxes horseshoes shadows wombats chalk beards clowns elevators kites magnets pottery clocks honeydew crowns unicorns currencies astrology acrobats censuses cobwebs fossils skateboards hijabs cataracts crickets medicine windmills cheese dinosaurs horses folklore confessions spiders bamboo moss zippers mirrors socks diabetes hunger flutes pickles boulders tantrums naps scorpions gorillas pancakes pumpkins kangaroos alarms llamas bananas grippers paintings peasants piracy trombones bulldozers rhinos applause doodling taxis hammocks marshmallows fountain penguins rhinestones hamstrings dragons volcanoes cartoons chimney sparklers hedgehogs sofas walnuts gamblers rainbows sidewalks ribbons ukuleles silk sleds puppets lanterns merchants termites carpenters alphabets shrimps carpets insomnia clay spoons backpacking lemons snails sirens scooters witches`,
  `billiards dominoes bowling karate cosplay harmonicas crochet pottery magic oysters souvenirs sneezing figs barbers humming blisters palaces beavers calculators cinnamon falcons envelopes eyelashes cabaret raffles etiquette calligraphy stickers skateboarding paparazzi alpacas toothpicks origami shampoo rhubarb algebra bonsai raisins gloves cookies escalators espionage cobras elevators telescopes jam craters dreams raccoons handbags pickpockets whales prosthetics mermaids luggage ballet vacuum aspirin mangoes birthdays vases earphones pears costumes skates scarves kangaroos cobblestones owls coconuts grandmothers seaweed butlers parades kidneys bagpipes daffodils sandals spoons camouflage sunsets rumors pickaxes clams bubbles ladders cutlery earplugs metaphors yoga mustaches staplers kettles sponges clay microwaves lettuce coupons allergies chimneys chapels aprons yogurt parachuting braids furnaces flashlights rattlesnakes dragonflies freckles pineapple acorns pigeons caves bottles marbles bananas clocks hieroglyphs mud volcanoes ghosts corn acne oranges wizards sardines statues cavities rubies menus lions peaches myths potholes chandeliers salad tricycles pelicans wreaths hopscotch turkeys mosques snoring tortillas zebras tadpoles generosity chessboards hedges jewelry balloons dwarfs cowboys ink walnuts cafes parrots scars zippers horses charities reindeer kiwis binoculars aliens bookmarks dinosaurs unicorns airports shrines leeks`,
];
const phrases = [
  [
    'We discussed X after Y.',
    'A question about X came up during Y.',
    'I measured X before Y.',
    'Check X again following Y.',
    'The estimate for X changed because of Y.',
    'An example involving X explains Y.',
    'Our first lesson on X covered Y.',
    'The instructor compared X with Y.',
    'Review the link between X and Y.',
    'How does X affect Y?',
    'Track X independently of Y.',
    'The concern with X was Y.',
  ],
  [
    'X featured in the debate over Y.',
    'Students recorded X alongside Y.',
    'A new chapter relates X to Y.',
    'The discussion turned to X despite Y.',
    'They considered X in light of Y.',
    'Results for X may depend on Y.',
    'What connects X to Y?',
    'The class examined X in the context of Y.',
    'Look at X separately from Y.',
    'X appeared in the section on Y.',
    'The speaker introduced X by describing Y.',
    'Remember X when planning for Y.',
  ],
];
const contexts = [
  'practice sessions|the second revision|a sudden change|seasonal variation|rising prices|common errors|local customs|equipment failure|early observations|a field trip|a small pilot project|training delays|the next inspection|the afternoon break|unexpected feedback|independent verification|the short demonstration|record keeping|limited supplies|routine maintenance|three unsuccessful attempts|the final exam|the annual meeting|a change of leadership|regional differences|the weekend shift|the last assignment|first impressions|daily routines|the discussion period|the summer project|a recent incident',
  'long term trends|the winter months|a different location|an informal interview|a remote workshop|the morning briefing|scheduling problems|the public exhibition|past experience|a staffing shortage|a budget cut|the follow up survey|the last quarter|the initial trial|a personal preference|a cancellation|the planning phase|the closing remarks|the progress report|a student exercise|a change in demand|a major renovation|the first draft|the historical background|a software update|future investment|a temporary arrangement|an expert panel|the revised guidelines|a private consultation|current policy|the written test',
];

const speakers = [
  'The field team|Morgan|Our coordinator|An experienced technician|The visiting scholar|A local newspaper|Our partners|A new intern|The committee|A skeptical reader|Casey|A graduate student|The previous director|Two volunteers|The regional lead|A supervisor|The finance office|We|An engineer|The editor|The night crew|The project owner|A consultant|Several teachers',
  'An external auditor|The workshop leader|River|This group|A staff member|The instructor|A caller|The original author|The presenter|An inspector|A retired manager|Two faculty members|The audience|A parent|A guest|The department|Three specialists|An analyst|The review board|The agency|They|The host|A field assistant|The panel',
];
const actions = [
  'asked for figures on|questioned the assumptions about|recalled a mistake with|drew a diagram of|found a better way to explain|raised concerns about|showed new results on|requested a second opinion about|mentioned an exception involving|tested a hypothesis about|needed more time to study|reviewed the data on|challenged an old rule about|disagreed over|wanted to document|prepared a brief on|cited examples of|noted a discrepancy in|summarized the history of|checked the estimates for',
  'read a report on|proposed a change involving|shared a story about|described a problem with|wrote a paper on|made a prediction about|revisited the decision on|put together a chart about|defended a claim about|explained the limits of|took another look at|invited comments on|suggested an experiment involving|evaluated the impact of|gave a talk about|held a debate on|demonstrated the importance of|discovered a pattern in|recorded the details of|asked a follow up question on',
];
const endings = [
  'before moving to the next slide|while waiting for a response|in a letter to the mayor|instead of starting from scratch|without citing the original article|during a short phone call|on the recommendation of a friend|to address questions from the crowd|as part of a larger study|over lunch with colleagues|in a note to the organizers|with help from an old textbook|for a new community program|on the way back to campus|using the available records|with only ten minutes to spare|outside regular working hours|in a message last Tuesday|on two separate occasions|as a reminder for next year|with an example from abroad|to avoid a misunderstanding|ahead of a formal review|for a group of beginners|behind closed doors|at the request of a sponsor|as a subject for further research|using an old photograph|in front of the whole class|during a visit to the capital|without much preparation|on a free training course',
  'in a conversation with neighbors|behind the scenes|just after midnight|while traveling across the country|at a local conference|using a small dataset|for the benefit of newcomers|on live television|in an anonymous memo|with a chart from last month|alongside several illustrations|with permission from the publisher|when the meeting resumed|for the opening presentation|instead of taking questions|as homework for the holidays|in support of a grant|at a nearby institute|in collaboration with researchers|while making a documentary|at a gathering in town|over the objections of a colleague|on a large whiteboard|in preparation for a vote|as the only example worth noting|for an online magazine|for the third time that day|as an additional requirement|in a recorded interview|under time pressure|while preparing for a competition|for a course on communication',
];
const places = [
  'Cambridge|Manchester|Berlin|Hamburg|Kyoto|Osaka|Mumbai|Bangalore|Delhi|Helsinki|Dublin|Perth|Sydney|Marseille|Madrid|Lima|Rome|Florence|Quebec|Denver|Houston|Chicago|Nairobi|Singapore|Dubai|Edinburgh|Wales|Greece|Spain|Portugal|Montreal|Bristol|London|Vancouver|France|Seoul|Mexico|Prague|Mexico City|Cologne|Brussels|Taipei|Scotland|Kolkata|Belfast|Cairo|Vienna|Toronto',
  'Zurich|Melbourne|Portland|Seattle|Boston|Orlando|Warsaw|Durban|Naples|Milan|Paris|Tokyo|Cape Town|Thailand|Istanbul|Rio|Johannesburg|Pune|Chennai|Jakarta|Sweden|Athens|Turkey|Barcelona|Lisbon|Beijing|Liverpool|Munich|Geneva|Venice|Budapest|Cardiff|Dundee|Atlanta|Florida|Baltimore|Cleveland|Copenhagen|Leeds|Brisbane|Oslo|Calgary|Poland|San Diego|Belgrade|Shanghai|Iceland|New York',
];
function build(split: number) {
  let state = [312119, 592837][split];
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T,>(items: T[]) => items[Math.floor(random() * items.length)];
  const topics = subjects[split].split('\n').map((line) => line.split('|'));
  const odd = oddities[split].split(' ');
  const details = contexts[split].split('|');
  const used = new Set<string>();
  const rows: { text: string; topic: number; file: number; phase: number }[] =
    [];
  function add(file: number, topic: number, phase: number) {
    for (;;) {
      const x = pick(topic < 0 ? odd : topics[topic]);
      const y =
        topic < 0
          ? pick(odd)
          : file < 485 || random() < 0.08
            ? pick(topics[topic])
            : pick(details);
      if (x === y) continue;
      const text =
        (file >= 485 && topic !== -1) || topic === -1
          ? [
              pick(speakers[split].split('|')),
              pick(['from', 'visiting', 'in', 'working near', 'based in']),
              pick(places[split].split('|')),
              pick(actions[split].split('|')),
              x,
              pick([
                'during',
                'before',
                'after',
                'in response to',
                'in light of',
                'in connection with',
              ]),
              topic < 0 ? pick(details) : y,
              pick(endings[split].split('|')),
            ].join(' ') + '.'
          : pick(phrases[split]).replace('X', x).replace('Y', y);
      if (used.has(text)) continue;
      used.add(text);
      rows.push({ text, topic, file, phase });
      return;
    }
  }
  function long(file: number, index: number, length: number, phase: number) {
    const stray = new Set<number>();
    while (stray.size < Math.round(length * 0.05))
      stray.add(Math.floor(random() * length));
    for (let j = 0; j < length; j++) {
      const other = index % 5 === 0 && Math.floor(j / 12) % 2 === 1;
      add(file, stray.has(j) ? -2 : (index + (other ? 11 : 0)) % 24, phase);
    }
  }
  for (let i = 0; i < 485; i++) {
    const topic = i < 200 ? -1 : Math.floor(random() * 10);
    for (let j = 0; j < (i < 200 ? 1 : 1 + (i % 5)); j++) add(i, topic, 0);
  }
  for (let i = 0; i < 35; i++)
    long(485 + i, i, 40 + 2 * ((i * 13 + 17) % 35), 0);
  for (let i = 0; i < 62; i++)
    add(520 + Math.floor(i / 3), i % 10 === 0 ? -1 : Math.floor(i / 3) % 24, 1);
  for (let i = 0; i < 35; i++)
    for (let j = 0; j < (i < 15 ? 4 : 3); j++) add(485 + i, i % 24, 1);
  long(541, 35, 88, 2);
  return rows;
}

globalThis.fetch = async () => {
  throw new Error('Cached MiniLM required');
};
const embed = createLocalEmbedder();
mkdirSync('.cache/sources-eval', { recursive: true });
for (const [split, name] of ['tune', 'holdout'].entries()) {
  if (process.argv[2] !== name) continue;
  const rows = build(split);
  const digest = createHash('sha256')
    .update(JSON.stringify([embeddingModel, rows]))
    .digest('hex');
  const vectors = [];
  for (const { text, topic, file, phase } of rows)
    vectors.push([phase, file, topic, await embed(text)]);
  const data = JSON.stringify({ digest, vectors });
  writeFileSync('.cache/sources-eval/' + name + '.json', data);
  console.log(name, digest, createHash('sha256').update(data).digest('hex'));
}
