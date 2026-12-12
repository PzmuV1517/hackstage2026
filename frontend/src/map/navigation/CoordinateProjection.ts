import type { LocationObject } from 'expo-location';
import { H, W, type Point } from '../MapGeometry';

// From the 2026 festival bounds in backend/app/festival.json. This rectangle
// can reject distant fixes but cannot align a schematic or prove admission.
const bounds = { north: 43.968, south: 43.959, east: 28.649, west: 28.636 };

export type Calibration = {
  project: (lat: number, lon: number) => Point | undefined;
  metresPerUnit: number;
  mapBearing: (trueHeading: number) => number;
};

// Requires surveyed landmark pairs, independent residual checks, a verified
// perimeter and an edition-specific mapping for mission coordinates.
export const verifiedPlan: Calibration | undefined = undefined;

export type Position = Point & { accuracy: number; bearing?: number };
export type Reading = { position?: Position; message?: string };

export function projectGPS({ coords, timestamp }: LocationObject, plan = verifiedPlan): Reading {
  const { latitude, longitude, accuracy, heading, speed } = coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 || !Number.isFinite(timestamp) || Date.now() - timestamp > 30000) {
    return { message: 'No recent GPS fix. Try again outside.' };
  }
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 20) {
    return { message: 'Low GPS accuracy. Navigation paused.' };
  }
  if (latitude > bounds.north || latitude < bounds.south || longitude > bounds.east || longitude < bounds.west) {
    return { message: 'Outside the 2026 festival bounds.' };
  }
  if (!plan) return { message: 'GPS received. The 2026 map needs calibration.' };
  const p = plan.project(latitude, longitude);
  if (!p || !(p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H)) return { message: 'Outside the mapped venue.' };
  const bearing = accuracy <= 10 && speed != null && speed > 0.8 && heading != null && heading >= 0 && heading < 360
    ? plan.mapBearing(heading) : undefined;
  return { position: { ...p, accuracy, bearing } };
}
