import type { Mission } from '../../../../contract/types';
import type { Pin } from '../CoordinateAdapter';
import { userLocation } from '../MapGeometry';
import { shortestPath, snap } from './Pathfinding';
import { accessPoint } from './WalkingGraph';

export type MissionPin = Extract<Pin, { kind: 'mission' }>;
export const isMission = (pin: Pin): pin is MissionPin => pin.kind === 'mission';

export function missionStatus({ completed, startsAt, endsAt }: Mission, at: string) {
  if (completed) return 'Completed';
  const now = Date.parse(at), start = Date.parse(startsAt);
  if (now < start) return 'Upcoming';
  return start <= now && now < Date.parse(endsAt) ? 'Available' : 'Ended';
}

const start = snap(userLocation.position, 0);

// Named sites have separate public approaches. For an arbitrary filming area,
// stop on a path inside its radius or report the missing connection.
export function routeTo(pin: MissionPin) {
  const access = pin.poiId && accessPoint(pin.poiId);
  const end = access ? snap(access, 0) : snap(pin, pin.radius);
  if (start && end) return shortestPath(start, end);
}
