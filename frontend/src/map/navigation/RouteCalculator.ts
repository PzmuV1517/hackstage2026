import type { Mission } from '../../../../contract/types';
import type { Pin } from '../CoordinateAdapter';
import { W, type Point } from '../MapGeometry';
import { pointAt, progressOn, shortestPath, snap, type Route } from './Pathfinding';

export type MissionPin = Extract<Pin, { kind: 'mission' }>;
export const isMission = (pin: Pin): pin is MissionPin => pin.kind === 'mission';
export const walkingSpeed = 1.2;
export const simulationSpeed = 15;
// Scenario assumption for the demo only. Never apply this to actual GPS fixes.
export const demoMetresPerUnit = 600 / W;

export function missionStatus({ completed, startsAt, endsAt }: Mission, at: string) {
  if (completed) return 'Completed';
  return Date.parse(startsAt) <= Date.parse(at) && Date.parse(at) < Date.parse(endsAt) ? 'Available' : 'Outside window';
}

export const status = (pin: MissionPin, at: string) => missionStatus(pin.mission, at);

export function walkingEstimate(units: number, metresPerUnit: number) {
  const left = Math.max(0, units) * metresPerUnit;
  return { left, metres: Math.ceil(left), minutes: Math.ceil(left / walkingSpeed / 60) };
}

export function approach(pin: MissionPin) {
  // A path inside the fixture's radius is an accessible destination.
  // Never connect a walkway to a stand by cutting across the last gap.
  return snap(pin, pin.radius);
}

export function routeTo(position: Point, pin: MissionPin, at: string) {
  if (status(pin, at) !== 'Available') return;
  const start = snap(position), end = approach(pin);
  if (start && end) return shortestPath(start, end);
}

export function nearest(position: Point, candidates: MissionPin[], at: string) {
  let best: { pin: MissionPin; route: Route } | undefined;
  for (const pin of candidates) {
    const route = routeTo(position, pin, at);
    if (route && (!best || route.length < best.route.length)) best = { pin, route };
  }
  return best;
}

export type Journey = {
  route: Route;
  travel: number;
  previous: number;
  arrived: boolean;
  walking: boolean;
  reroutes: number;
};

export function begin(route: Route): Journey {
  return { route, travel: 0, previous: 0, arrived: route.length === 0, walking: false, reroutes: 0 };
}

export function advance(trip: Journey, travel: number, accuracy: number, metresPerUnit: number): Journey {
  // Require a good fix and approach along the path. Do not equate arrival with completion.
  const arrived = accuracy <= 8 && (trip.route.length - travel) * metresPerUnit <= 5;
  return { ...trip, travel: arrived ? trip.route.length : travel, arrived, walking: trip.walking && !arrived };
}

export function match(trip: Journey, p: Point, accuracy: number, metresPerUnit: number) {
  const { travel, gap } = progressOn(trip.route, p);
  const tolerance = Math.max(6, accuracy * 1.5) / metresPerUnit;
  if (gap > tolerance || travel < trip.travel - tolerance) return;
  return advance(trip, Math.max(trip.travel, travel), accuracy, metresPerUnit);
}

export function step(trip: Journey, seconds: number) {
  const units = seconds * walkingSpeed * simulationSpeed / demoMetresPerUnit;
  const next = advance(trip, trip.travel + units, 0, demoMetresPerUnit);
  return { trip: next, point: pointAt(next.route, next.travel) };
}
