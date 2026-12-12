import type { Festival, MapSnapshot, Mission, Performance } from '../../../contract/types';
import { places, type Landmark, type Point } from './MapGeometry';

export type Recording = MapSnapshot['videos'][number];
export type Pin = Landmark
  | (Point & { kind: 'video'; id: string; name: string; video: Recording })
  | (Point & { kind: 'mission'; id: string; name: string; mission: Mission; radius: number; location?: string });

const demoUnits = 690;

// An illustration for the 2025 fixture only. Rotate the fixture 180° so the
// audience faces stage A. Preserve pairwise distances at one uniform scale.
// Never use this transform for GPS or live API data.
export function demoProjection(festival: Festival, mock: boolean) {
  const origin = festival.stages.find(s => s.id === 'st_main');
  if (!mock || !origin || !festival.startsAt.startsWith('2025-')) return;
  return (point: Point) => ({
    x: places[0].x - (point.x - origin.x) * demoUnits,
    y: places[0].y - (point.y - origin.y) * demoUnits,
  });
}

export function mapPins(festival: Festival, mock: boolean, videos: Recording[], missions: Mission[], shows: Performance[]): Pin[] {
  const project = demoProjection(festival, mock);
  if (!project) return places;
  const songs = shows.flatMap(show => show.setlist);
  return [
    ...places,
    ...videos.map(video => ({
      ...project(video), kind: 'video' as const, id: video.videoId, video,
      name: (songs.find(song => song.id === video.songPlayId)?.title ?? 'Recording') + ' · ' + video.videoId,
    })),
    ...missions.map(mission => ({
      ...project(mission), kind: 'mission' as const, id: mission.id, mission, name: mission.title,
      radius: mission.radius * demoUnits,
      location: festival.places.find(p => p.x === mission.x && p.y === mission.y)?.name,
    })),
  ];
}
