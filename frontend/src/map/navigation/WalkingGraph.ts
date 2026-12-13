import walkways from '../data/walkways.json';
import { userLocation, type Point } from '../MapGeometry';

export type Edge = { a: Point; b: Point; length: number };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const nodes = new Map<string, Point>(walkways.nodes.map(n => [n.id, { x: n.x, y: n.y }]));
nodes.set(walkways.originNodeId, userLocation.position);
const access: Record<string, string> = walkways.poiAccessNodes;
export const accessPoint = (poiId: string) => nodes.get(access[poiId]);

// Only named endpoints share identity. A polyline crossing is not a junction.
export const network: Edge[] = walkways.edges.flatMap(({ from, to, polyline }) => {
  const line = [nodes.get(from)!, ...polyline.slice(1, -1), nodes.get(to)!];
  return line.slice(1).map((b, i) => ({ a: line[i], b, length: distance(line[i], b) }));
});
