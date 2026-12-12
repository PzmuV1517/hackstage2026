import type { Point } from '../MapGeometry';
import { distance, network, type Edge } from './WalkingGraph';

export type Snap = { point: Point; edge: Edge; gap: number };
export type Route = { points: Point[]; offsets: number[]; length: number };

export function project(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export function snap(p: Point, radius?: number, edges = network) {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
  let best: Snap | undefined;
  for (const edge of edges) {
    const point = project(p, edge.a, edge.b);
    const gap = distance(p, point);
    if (gap <= (radius ?? edge.tolerance) && (!best || gap < best.gap)) best = { point, edge, gap };
  }
  return best;
}

// A* over undirected walkways. Split at the two projected endpoints for this
// search only. Euclidean distance underestimates any path along these edges.
export function shortestPath(start: Snap, end: Snap, edges = network, heuristic = distance): Route | undefined {
  const adjacent = new Map<Point, Map<Point, number>>();
  function connect(a: Point, b: Point, length = distance(a, b)) {
    if (!adjacent.has(a)) adjacent.set(a, new Map());
    if (!adjacent.has(b)) adjacent.set(b, new Map());
    adjacent.get(a)!.set(b, length);
    adjacent.get(b)!.set(a, length);
  }
  for (const { a, b, length } of edges) connect(a, b, length);
  for (const { point, edge } of [start, end]) {
    connect(point, edge.a);
    connect(point, edge.b);
  }
  if (start.edge === end.edge) connect(start.point, end.point);

  const open = new Set([start.point]);
  const cost = new Map([[start.point, 0]]);
  const parent = new Map<Point, Point>();
  while (open.size) {
    let current = start.point;
    let lowest = Infinity;
    for (const point of open) {
      const score = cost.get(point)! + heuristic(point, end.point);
      if (score < lowest) { current = point; lowest = score; }
    }
    if (current === end.point) {
      const points: Point[] = [];
      while (true) {
        if (!points.length || distance(current, points[0]) > 0.001) points.unshift(current);
        const previous = parent.get(current);
        if (!previous) break;
        current = previous;
      }
      return { points, offsets: points.map(p => cost.get(p)!), length: cost.get(end.point)! };
    }
    open.delete(current);
    for (const [next, length] of adjacent.get(current)!) {
      const candidate = cost.get(current)! + length;
      if (candidate < (cost.get(next) ?? Infinity)) {
        cost.set(next, candidate);
        parent.set(next, current);
        open.add(next);
      }
    }
  }
}

export function pointAt(route: Route, travel: number): Point {
  'worklet';
  const { points, offsets } = route;
  for (let i = 1; i < points.length; i++) {
    if (offsets[i] < travel) continue;
    const t = Math.max(0, (travel - offsets[i - 1]) / (offsets[i] - offsets[i - 1]));
    const a = points[i - 1], b = points[i];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return points[points.length - 1];
}

export function progressOn(route: Route, p: Point) {
  let gap = distance(route.points[0], p), travel = 0;
  route.points.slice(1).forEach((b, i) => {
    const a = route.points[i];
    const projected = project(p, a, b);
    const d = distance(p, projected);
    if (d < gap) {
      gap = d;
      travel = route.offsets[i] + distance(a, projected);
    }
  });
  return { gap, travel };
}
