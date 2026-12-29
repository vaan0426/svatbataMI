import type { Point } from "./mercator";

// Значки на едно и също (или твърде близко) място се раздалечават малко — винаги по един и
// същи начин: първата по номер остава на мястото си, следващите застават в кръг около него, първо отдясно
// (иглите са по-високи, отколкото широки, и една до друга не се крият).

export interface Mark extends Point {
  id: number;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const RINGS = 8;

/**
 * Новите места по номер. minDistance и bounds са в същите единици като точките (пиксели).
 * rings — най-много на колко кръга може да се отдалечи значка; без свободно място остава на своето.
 */
export function spreadMarks(
  marks: readonly Mark[],
  minDistance: number,
  bounds: Bounds,
  rings: number = RINGS,
): Map<number, Point> {
  const placed = new Map<number, Point>();
  const free = (point: Point) =>
    [...placed.values()].every((other) => Math.hypot(other.x - point.x, other.y - point.y) >= minDistance - 0.001);
  const inside = (point: Point) =>
    point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom;

  for (const mark of [...marks].sort((a, b) => a.id - b.id)) {
    const own = { x: mark.x, y: mark.y };
    placed.set(mark.id, free(own) ? own : (around(own, minDistance, rings, (point) => inside(point) && free(point)) ?? own));
  }
  return placed;
}

/** Първото свободно място по кръговете около точката, като се тръгне отдясно по часовника. */
function around(centre: Point, step: number, rings: number, fits: (point: Point) => boolean): Point | null {
  for (let ring = 1; ring <= rings; ring += 1) {
    const slots = ring * 6;
    for (let slot = 0; slot < slots; slot += 1) {
      const angle = (slot / slots) * 2 * Math.PI;
      const point = { x: centre.x + Math.cos(angle) * ring * step, y: centre.y + Math.sin(angle) * ring * step };
      if (fits(point)) return point;
    }
  }
  return null;
}
