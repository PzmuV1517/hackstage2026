export const W = 1080;
export const H = 1020;
export type Point = { x: number; y: number };
export type Landmark = Point & {
  id: string;
  stageId?: string;
  name: string;
  kind: 'stage' | 'music' | 'gate' | 'food' | 'bar' | 'medical' | 'vip' | 'wc' | 'activation' | 'atm';
  note: string;
  level: number;
};

// Coordinates on the 2026 edition plan, before its legend. See SOURCES.md.
export const places: Landmark[] = [
  { id: 'A', x: 231, y: 792, kind: 'stage', name: 'Beach, Please! Stage', note: 'Main Stage', level: 0 },
  { id: 'B', x: 1014, y: 304, kind: 'stage', name: 'Essence Stage', note: 'Diagonal stage by the upper plaza', level: 0 },
  { id: 'C', x: 575, y: 853, kind: 'stage', name: 'Nibiru Arena', note: 'Between the two VIP decks', level: 0 },
  { id: 'D', x: 779, y: 645, kind: 'stage', name: 'The Fool', note: 'Stand-up comedy', level: 0 },
  { id: 'Q', x: 649, y: 419, kind: 'music', name: 'Eclipse Music Spot', note: 'Food area', level: 1 },
  { id: 'R', x: 487, y: 521, kind: 'music', name: 'Domeniile Mitroi', note: 'Music spot', level: 1 },
  { id: 'S', x: 339, y: 446, kind: 'music', name: 'The Bus', note: 'Music spot', level: 1 },
];

function group(kind: Landmark['kind'], name: string, level: number, ...points: [number, number][]) {
  points.forEach(([x, y], i) => places.push({
    id: kind + i, name, x, y, kind, level,
    note: points.length > 1 ? 'Location ' + (i + 1) + ' of ' + points.length : 'Festival services',
  }));
}

group('gate', 'Entrance', 0, [67, 137], [1012, 1002]);
group('food', 'Food court', 0, [701, 445]);
group('medical', 'First aid', 1, [72, 388]);
group('vip', 'VIP', 1, [82, 569], [472, 782], [679, 801]);
group('wc', 'Restrooms', 1, [35, 550], [84, 252], [827, 266], [697, 751]);
group('activation', 'Partner activations', 1, [319, 350], [503, 360], [803, 777], [385, 430]);
group('bar', 'Drinks', 2, [146, 547], [142, 585], [438, 444], [477, 620], [499, 699], [512, 495],
  [754, 623], [863, 625], [898, 577], [971, 664], [974, 433], [880, 320], [434, 218], [476, 236], [396, 190]);
group('atm', 'ATM', 2, [277, 216], [953, 798]);
