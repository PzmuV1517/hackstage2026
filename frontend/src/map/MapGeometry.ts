import config from './data/map-config.json';
import { pois } from './data/pois.json';

export const { width: W, height: H } = config.coordinateSpace;
export const { userLocation, presentation, heatmap } = config;
export type Point = { x: number; y: number };

const categories = {
  stage: 'Stage', music: 'Music spot', gate: 'Entrance', food: 'Food court', bar: 'Drinks',
  medical: 'First aid', vip: 'VIP area', wc: 'Restrooms', activation: 'Sponsor', atm: 'ATM',
  experience: 'Experience', parking: 'Parking', bus: 'Bus stop', heliport: 'Heliport',
  sport: 'Sports', shop: 'Shop', topup: 'Top-up',
};

export type Landmark = Point & {
  id: string;
  stageId?: string;
  name: string;
  kind: keyof typeof categories;
  note: string;
  level: number;
  officialCode?: string;
};

// The music and partner legends each have their own codes, independent of stages.
const additional = [
  { id: 'music-eclipse', label: 'Eclipse Music Spot', kind: 'music', x: 994, y: 403, officialCode: 'Q', minZoomLevel: 1 },
  { id: 'music-mitroi', label: 'Domeniile Mitroi', kind: 'music', x: 789, y: 236, officialCode: 'R', minZoomLevel: 1 },
  { id: 'music-bus', label: 'The Bus', kind: 'music', x: 710, y: 444, officialCode: 'S', minZoomLevel: 1 },
  { id: 'sponsor-coke', label: 'Coca-Cola stand', kind: 'activation', x: 574, y: 433, officialCode: 'C', minZoomLevel: 1 },
];

export const places: Landmark[] = [...pois, ...additional].map(p => {
  const kind = p.kind as Landmark['kind'];
  return { id: p.id, name: p.label, x: p.x, y: p.y, kind, officialCode: p.officialCode,
    level: p.minZoomLevel, note: p.id === 'stage-main' ? 'Main Stage' : categories[kind] };
});
