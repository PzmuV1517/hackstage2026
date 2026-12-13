import type { Festival, MapSnapshot, Mission, Performance } from '../../../contract/types';
import { H, W, places, type Landmark, type Point } from './MapGeometry';

export type Recording = MapSnapshot['videos'][number];
export type Pin = Landmark
  | (Point & { kind: 'video'; id: string; name: string; video: Recording })
  | (Point & { kind: 'mission'; id: string; name: string; mission: Mission; radius: number; location?: string; poiId?: string });

const sites2026: Record<string, Point & { poiId: string }> = {
  st_main: { x: 0.2139, y: 0.7765, poiId: 'stage-main' },
  st_2: { x: 0.9389, y: 0.298, poiId: 'stage-essence' },
  pl_gate: { x: 0.062, y: 0.1343, poiId: 'gate-nw' },
  pl_food: { x: 0.6491, y: 0.4363, poiId: 'food-central' },
  pl_vip: { x: 0.0759, y: 0.5578, poiId: 'vip-main' },
  pl_coke: { x: 0.2954, y: 0.3431, poiId: 'sponsor-coke' },
};
const byId = new Map(places.map(p => [p.id, p]));
const nw = byId.get('gate-nw')!, se = byId.get('gate-se')!;
const entrance = sites2026.pl_gate;
const exit = { x: 1012 / 1080, y: 1002 / 1020 };

// The API still describes the former 1080 × 1020 plan. Fit its local offsets
// to the illustrated landmarks, including the two principal path junctions.
// These are visual control pairs, not a geographic calibration.
const anchors: [number, number, Point][] = [
  ...Object.values(sites2026).map(({ x, y, poiId }): [number, number, Point] => [x, y, byId.get(poiId)!]),
  [575 / 1080, 853 / 1020, byId.get('stage-nibiru')!], [779 / 1080, 645 / 1020, byId.get('stage-comedy')!],
  [exit.x, exit.y, se], [72 / 1080, 388 / 1020, byId.get('medical-west')!],
  [250 / 1080, 591 / 1020, { x: 645, y: 601 }], [519 / 1080, 450 / 1020, { x: 883, y: 438 }],
];
// Approximate illustration pixels per normalized unit, measured between both entrances.
const units = Math.hypot(se.x - nw.x, se.y - nw.y) / Math.hypot(exit.x - entrance.x, exit.y - entrance.y);
export function projectPlan(point: Point): Point {
  let x = 0, y = 0, sum = 0;
  for (const [ax, ay, target] of anchors) {
    const dx = point.x - ax, dy = point.y - ay;
    const d2 = dx * dx + dy * dy;
    if (!d2) return { x: target.x, y: target.y };
    const weight = 1 / d2;
    x += (target.x + dx * units) * weight;
    y += (target.y + dy * units) * weight;
    sum += weight;
  }
  // Extrapolation beyond the outer landmarks can overshoot the image edge.
  return { x: Math.max(0, Math.min(W, x / sum)), y: Math.max(0, Math.min(H, y / sum)) };
}

// Only the 2025 fixture faces the opposite direction.
const demoUnits = 690;
export function demoProjection(festival: Festival, mock: boolean) {
  const origin = festival.stages.find(s => s.id === 'st_main');
  if (!mock || !origin || !festival.startsAt.startsWith('2025-')) return;
  const main = byId.get('stage-main')!;
  return (point: Point) => ({
    x: main.x - (point.x - origin.x) * demoUnits,
    y: main.y - (point.y - origin.y) * demoUnits,
  });
}

export function mapPins(festival: Festival, mock: boolean, videos: Recording[], missions: Mission[], shows: Performance[]): Pin[] {
  const live = !mock && festival.startsAt.startsWith('2026-');
  const project = live ? projectPlan : demoProjection(festival, mock);
  if (!project) return places;
  const sites = [...festival.stages, ...festival.places];
  const songs = shows.flatMap(show => show.setlist);
  return [
    ...places.map(place => {
      if (place.kind !== 'stage' && place.kind !== 'music') return place;
      const stage = festival.stages.find(s => live ? sites2026[s.id]?.poiId === place.id || s.name === place.name
        : s.id === 'st_main' && place.id === 'stage-main');
      return { ...place, stageId: stage?.id };
    }),
    ...videos.map(video => ({
      ...project(video), kind: 'video' as const, id: video.videoId, video,
      name: (songs.find(song => song.id === video.songPlayId)?.title ?? 'Recording') + ' · ' + video.videoId,
    })),
    ...missions.map(mission => {
      const site = sites.find(p => p.x === mission.x && p.y === mission.y);
      const anchor = live && site ? sites2026[site.id] : undefined;
      const target = project(mission);
      // The audience lawn between the main VIP deck and the eastern stands
      // shares the stage's plaza approach. Never extend the path onto the lawn.
      const mainField = live && !site && target.x >= 545 && target.x <= 835 && target.y >= 610 && target.y <= 770;
      return {
        ...target,
        kind: 'mission' as const, id: mission.id, mission, name: mission.title,
        radius: mission.radius * (live ? units : demoUnits),
        location: mainField ? 'Main Stage lawn' : site?.name,
        poiId: mainField ? 'stage-main' : anchor?.x === mission.x && anchor.y === mission.y ? anchor.poiId : undefined,
      };
    }),
  ];
}
