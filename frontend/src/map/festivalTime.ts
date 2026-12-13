import type { Mission } from '../../../contract/types';

const start = process.env.EXPO_PUBLIC_DEMO_TIME;
export const replayTime = start && Number.isFinite(Date.parse(start)) ? start : undefined;
const startedAt = Date.parse(process.env.EXPO_PUBLIC_DEMO_STARTED_AT ?? '');

// Keep the event's UTC offset, including when PostgreSQL returns UTC timestamps.
export function festivalTime(ms: number, reference: string) {
  const offset = reference.endsWith('Z') ? 'Z' : reference.slice(-6);
  const midnight = '2000-01-01T00:00:00';
  const local = ms + Date.parse(midnight + 'Z') - Date.parse(midnight + offset);
  return new Date(local).toISOString().slice(0, 19) + offset;
}

// An explicit server clock takes precedence. Older servers only return mission windows.
// Without a launch timestamp, start at the configured replay and align to the first
// observed mission tick. Repeated polls of the same tick must never rewind the clock.
let observedAt = performance.now();
let festivalMs = replayTime ? Date.parse(replayTime) : 0;
let lastTick: number | undefined;
let anchored = false;
let frozen = false;

export function syncFestivalClock(items: Mission[], serverDate: string | null, eventTime?: string, paused = false) {
  if (!replayTime) return;
  const now = performance.now();
  frozen = paused;
  if (eventTime && Number.isFinite(Date.parse(eventTime))) {
    festivalMs = Date.parse(eventTime);
    observedAt = now;
    return;
  }
  const serverMs = Date.parse(serverDate ?? '');
  if (!anchored && Number.isFinite(startedAt)) {
    festivalMs = Date.parse(replayTime) + Math.max(0, (Number.isFinite(serverMs) ? serverMs : Date.now()) - startedAt);
    observedAt = now;
    anchored = true;
  }
  if (!items.length) return;
  const tick = Math.max(...items.filter(m => !m.instructions).map(m => Date.parse(m.startsAt)));
  if (!Number.isFinite(tick) || tick === lastTick) return;
  const current = festivalMs + now - observedAt;
  // The backend generates a fresh set every ten minutes, also after a worker restart.
  if (current < tick || current >= tick + 600000) {
    festivalMs = tick;
    observedAt = now;
  }
  lastTick = tick;
}

export function festivalNow() {
  return replayTime ? festivalTime(festivalMs + (frozen ? 0 : performance.now() - observedAt), replayTime) : new Date().toISOString();
}
