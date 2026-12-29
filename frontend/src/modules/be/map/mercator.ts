// Сметки с географски места: къде пада точка в пиксели при дадено приближение (проекцията
// на картата, Web Mercator) и колко километра са две места едно от друго. Без връзка с картата.

export interface Place {
  latitude: number;
  longitude: number;
}

/** Точка в пиксели. */
export interface Point {
  x: number;
  y: number;
}

/** Правоъгълник върху картата: [[запад, юг], [изток, север]] — редът на библиотеката. */
export type Box = [[number, number], [number, number]];

/** Докъдето стига картата: България и малко около нея. По-далечно място не се рисува. */
export const MAP_BOUNDS: Box = [
  [19.0, 39.0],
  [32.0, 46.5],
];

/** Цяла България — началният изглед. */
export const BULGARIA: Box = [
  [22.3, 41.2],
  [28.7, 44.25],
];

/** Ширината на света в пиксели при приближение 0 (плочките на библиотеката са 512 px). */
const TILE = 512;
const EARTH_RADIUS_KM = 6371;

/** Редът на библиотеката: първо дължината. */
export const lngLat = (place: Place): [number, number] => [place.longitude, place.latitude];

/** Мястото, ако и двете числа ги има и то е на картата; иначе null (например разменени числа). */
export function placeOf(latitude: number | null | undefined, longitude: number | null | undefined): Place | null {
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  const [[west, south], [east, north]] = MAP_BOUNDS;
  const inside = latitude >= south && latitude <= north && longitude >= west && longitude <= east;
  return inside ? { latitude, longitude } : null;
}

/** Мястото в пиксели от горния ляв ъгъл на света при това приближение. */
export function worldPoint({ latitude, longitude }: Place, zoom: number): Point {
  const size = TILE * 2 ** zoom;
  const sine = Math.sin((latitude * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * size,
  };
}

/** Разстоянието по права линия (по кълбото). */
export function kmBetween(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const half =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(half));
}
