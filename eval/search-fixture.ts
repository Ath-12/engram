// Each row describes a fictional organization, its policies and three independently
// sourced answers. The fourth question asks about a related but undocumented fact.
const cases: [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
][] = [
  [
    'Alder Bikes',
    'Replace brake pads when the groove disappears.',
    'Rentals require a photo ID.',
    'Take cracked frames to the east depot.',
    'how do i know when the brakes on my Alder bike are worn?',
    'Alder Bikes rental documents',
    'where do cracked Alder frames go',
    'Does Alder rent tandem bikes?',
  ],
  [
    'Cobalt Library',
    'Renew loans twice online unless another reader is waiting.',
    'Return laptops to the upstairs help desk.',
    'Borrowers under 16 need parental consent.',
    'can i keep a Cobalt book longer?',
    'Cobalt libray laptop dropoff',
    'how old to borrow alone at Cobalt Library',
    'What is the Cobalt Library fine for a lost laptop?',
  ],
  [
    'Delta Kitchen',
    'Cool cooked rice in shallow trays within one hour.',
    'Weekend orders close Thursday at noon.',
    'Keep allergy forms in the blue folder.',
    'Delta Kitchen rice cooling rule',
    'when to order Saturday lunch from Delta?',
    'where are the Delta allergy papers kept',
    'Does Delta Kitchen use peanut oil?',
  ],
  [
    'Birch Studio',
    'Fire clay at 1050 degrees after drying.',
    'Rinse brushes in the settling bucket.',
    'Reserve wheels through the pottery calendar.',
    'temperature for firing Birch clay?',
    'where do I clean paintbrushes at Birch Studio',
    'Birch potery wheel bookings',
    'Birch Studio kiln repair price?',
  ],
  [
    'Ember Radio',
    'Save interviews in lossless WAV format.',
    'Playback starts at 7pm on Fridays.',
    'Send listener corrections to the night editor.',
    'what file type for Ember recordings',
    'Ember Radio Friday playback time',
    'who handles Ember listener mistakes',
    'How many people tune in to Ember Radio?',
  ],
  [
    'Luna Ferry',
    'Board bicycles at the rear gate.',
    'Fog suspends crossings below 200 metres visibility.',
    'Tickets remain valid for 48 hours.',
    'where can I get on Luna with a bike',
    'when is Luna Ferry cancelled for fog',
    'Luna fery ticket expiry',
    'Can dogs ride the Luna Ferry?',
  ],
  [
    'Coral Books',
    'Preorders ship on publication day.',
    'Store credit expires after twelve months.',
    'Gift wrap costs three dollars per parcel.',
    'when will Coral send my advance purchase',
    'how long is Coral Books credit good for',
    'Coral Books gift wrapping fee',
    'Does Coral Books sell audiobooks?',
  ],
  [
    'Northstar Camp',
    'Bring a sleeping bag rated below freezing.',
    'Meet the shuttle at Pine station.',
    'Collect cabin keys from the ranger.',
    'sleeping bag warmth for Northstar Camp',
    'where to catch Northstar bus',
    'who has the Northstar cabin keys',
    'What meals does Northstar Camp provide?',
  ],
  [
    'Opal Print',
    'Allow three millimetres of bleed on flyers.',
    'Submit artwork as a PDF with embedded fonts.',
    'Pick up posters after 4pm.',
    'Opal Print flyer bleed',
    'which format should i send my Opal design in',
    'Opal poster colect time',
    'Can Opal Print laminate posters?',
  ],
  [
    'Willow Farm',
    'Plant onions after the last frost.',
    'Store apples away from potatoes.',
    'Water seedlings at dawn.',
    'when to sow onions at Willow Farm',
    'what produce should Willow keep apart',
    'Willow seedling watering schedule',
    'What fertilizer does Willow Farm use for onions?',
  ],
  [
    'Quartz Theatre',
    'Doors open thirty minutes before curtain.',
    'Wheelchair users enter via the courtyard.',
    'Exchange tickets up to two days before the show.',
    'how early can I get into Quartz Theatre',
    'Quartz accessible entrance',
    'can I swap my Quartz seats the day before',
    'Does Quartz Theatre have a cloakroom?',
  ],
  [
    'Indigo Trails',
    'Mark detours with orange ribbons.',
    'Hikers sign out at the visitor centre.',
    'Close wooden bridges during floods.',
    'what color shows an Indigo route change',
    'where should Indigo hikers check out',
    'Indigo Trails bridge closure rule',
    'How long is the Indigo Trails summit walk?',
  ],
  [
    'Copper Coffee',
    'Grind beans just before brewing.',
    'Flush the steam wand after every drink.',
    'Keep oat milk below four degrees.',
    'Copper Coffee grinding timing',
    'how often should i clean the Copper steamer',
    'Copper coffe oat milk storage temperature',
    'Where are Copper Coffee beans grown?',
  ],
  [
    'Meadow Pool',
    'Lane swimmers must wear caps.',
    'The deep end closes during lessons.',
    'Locker deposits are refunded at reception.',
    'what to wear on my head at Meadow Pool',
    'when is the Meadow deep section off limits',
    'where do I get my Meadow locker money back',
    'How deep is Meadow Pool?',
  ],
  [
    'Juniper Lab',
    'Label samples with the collection date.',
    'Log instrument repairs in the red book.',
    'Only supervisors can approve purchases.',
    'what goes on Juniper sample labels',
    'Juniper Lab equipment maintenance records',
    'who signs off spending at Juniper',
    'How long does Juniper Lab retain samples?',
  ],
];

const shared = [
  'Request a refund within fourteen days with a receipt.',
  'Register for a weekend workshop at the front desk.',
  'Report equipment faults to the duty manager.',
  'Volunteers arriving early should use the side door.',
  'Send booking changes to the reservations team.',
  'Training starts at nine on Monday mornings.',
  'Leave deliveries at the north entrance.',
  'The equipment desk closes at six.',
  'Group reservations require a deposit.',
  'Submit repair requests through the online form.',
  'Keep receipts for all equipment purchases.',
];

export const notes = cases.flatMap(([name, ...row], group) =>
  [...row.slice(0, 3), ...shared].map((fact, index) => ({
    id: String(group * 14 + index).padStart(3, '0'),
    source: group + '-' + index,
    text: name + ' — ' + fact,
  })),
);
// Multiple imports of near-identical workshop notices compete with the policies.
for (let group = 0; group < cases.length; group++) {
  for (const day of [
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]) {
    notes.push({
      id: String(notes.length),
      source: group + '-4',
      text:
        cases[group][0] +
        ' — Register for the weekend workshop at the front desk on ' +
        day +
        '.',
    });
  }
}
export const questions = cases.flatMap((row, group) =>
  row.slice(4).map((query, i) => ({
    query,
    source: i === 3 ? null : group + '-' + i,
    split: group < 10 ? 'tune' : 'holdout',
  })),
);
// The same answer sources must also be found without their organization name.
[
  'when do worn brake pads need changing?',
  'how often can I extend the books I checked out?',
  'leftover rice safe cooling deadline',
  'how hot should the kiln get for dried pottery',
  'which audio format preserves quality for interviews',
  'can cyclists use the front of the boat?',
  'does my book arrive before release if ordered early',
  'camping bedding for cold nights',
  'how much extra paper around a printed handout?',
  'can i plant onion bulbs before winter ends',
  'how soon before the performance can the audience enter?',
  'what should I follow when the hiking path is diverted',
  'should i buy preground coffee?',
  'do swimmers have to cover their hair?',
  'which date should be written on a specimen?',
].forEach((query, group) =>
  questions.push({
    query,
    source: group + '-0',
    split: group < 10 ? 'tune' : 'holdout',
  }),
);
