import { MAP_HEIGHT, MAP_WIDTH, PROJECTION } from "./geometry";

// От географско място към точка в рисунката (и обратно не е нужно).

/** Точка в единиците на рисунката (или в пиксели на сцената). */
export interface Point {
  x: number;
  y: number;
}

export function project(latitude: number, longitude: number): Point {
  const { pad, lon0, lat1, kx, ky } = PROJECTION;
  return { x: pad + (longitude - lon0) * kx, y: pad + (lat1 - latitude) * ky };
}

/** Мястото в рисунката; null — няма място или то е извън нея (например разменени числа). */
export function placeOf(latitude: number | null | undefined, longitude: number | null | undefined): Point | null {
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  const point = project(latitude, longitude);
  const inside = point.x >= 0 && point.x <= MAP_WIDTH && point.y >= 0 && point.y <= MAP_HEIGHT;
  return inside ? point : null;
}
