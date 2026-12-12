import type { Multicam } from '../../../contract/types';

export type Angle = Multicam['cameras'][number] & { thumb?: string | null };
export type Fragment = { id: number; source: Angle; start: number; end: number };
export const length = (part: Fragment) => part.end - part.start;
export const total = (list: Fragment[]) => list.reduce((s, part) => s + length(part), 0);
export const limit = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
export const endOf = (source: Angle) => source.songStartS + source.durationS;
export const covers = (source: Angle, t: number) => source.songStartS <= t && t < endOf(source);
export const maxSeconds = 120;
export const maxShots = 24;
export const minSeconds = 0.25;

export function fragment(id: number, list: Fragment[], source: Angle, at: number) {
  const end = endOf(source);
  const start = covers(source, at) && end - at >= minSeconds ? at : source.songStartS;
  const duration = Math.min(5, end - start, maxSeconds - total(list));
  if (list.length >= maxShots || duration < minSeconds) return;
  return { id, source, start, end: start + duration };
}

export function trim(list: Fragment[], index: number, side: 'start' | 'end', value: number) {
  const part = list[index];
  const room = maxSeconds - total(list) + length(part);
  const [low, high] = side === 'start'
    ? [Math.max(part.source.songStartS, part.end - room), part.end - minSeconds]
    : [part.start + minSeconds, Math.min(endOf(part.source), part.start + room)];
  return list.map((p, i) => i === index ? { ...p, [side]: limit(value, low, high) } : p);
}

export function move(list: Fragment[], from: number, to: number) {
  const result = list.slice();
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

export function locate(list: Fragment[], time: number) {
  let offset = 0;
  for (let i = 0; i < list.length; i++) {
    const part = list[i];
    if (time < offset + length(part) || i === list.length - 1) {
      return { index: i, time: limit(part.start + time - offset, part.start, part.end) };
    }
    offset += length(part);
  }
  return { index: 0, time: 0 };
}
