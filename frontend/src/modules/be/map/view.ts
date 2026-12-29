import { kmBetween, type Box, type Place } from "./mercator";

// Коя част от картата се гледа: кои фирми са „в града“, кутията около тях, кой град е
// пред очите и докога фирмите се събират. Без връзка с картата.

/** Докъде от центъра фирмата е „в града“; по-далечна не участва в приближаването. */
export const TOWN_RADIUS_KM = 10;

/** Под това приближение се виждат кръгчетата на градовете, от него нагоре — самите фирми. */
export const FIRMS_FROM_ZOOM = 9;
/** От това приближение нагоре фирмите не се събират: на едно място са само раздалечени. */
export const APART_FROM_ZOOM = 17;

/** Приближението към един град: нито цялата страна, нито отделна сграда. */
export const TOWN_ZOOM_MIN = 9.5;
export const TOWN_ZOOM_MAX = 15;
/** Град без нито една фирма с точно място: центърът му на това приближение. */
export const TOWN_ZOOM_EMPTY = 12;

/**
 * Местата, по които се приближава градът: тези край центъра му. Една зала на 30 км иначе
 * отдалечава всички останали. Ако край центъра няма нито една, взимат се всички.
 */
export function nearTown<T extends Place>(centre: Place, places: readonly T[]): T[] {
  const near = places.filter((place) => kmBetween(centre, place) <= TOWN_RADIUS_KM);
  return near.length > 0 ? near : [...places];
}

/** Най-малката кутия около местата; null — няма нито едно. */
export function boundsOf(places: readonly Place[]): Box | null {
  if (places.length === 0) return null;
  const longitudes = places.map((place) => place.longitude);
  const latitudes = places.map((place) => place.latitude);
  return [
    [Math.min(...longitudes), Math.min(...latitudes)],
    [Math.max(...longitudes), Math.max(...latitudes)],
  ];
}

/** Дали мястото е в кутията или съвсем близо до нея (margin — част от размера ѝ). */
export function inBox(place: Place, [[west, south], [east, north]]: Box, margin = 0.2): boolean {
  const wide = (east - west) * margin;
  const high = (north - south) * margin;
  return (
    place.longitude >= west - wide &&
    place.longitude <= east + wide &&
    place.latitude >= south - high &&
    place.latitude <= north + high
  );
}

/**
 * Градът пред очите, когато човек мести картата сам: най-близкият до средата ѝ от градовете с
 * фирми. Отдалеч (виждат се кръгчетата) никой град не е избран.
 */
export function townInView<T extends { at: Place }>(towns: readonly T[], centre: Place, zoom: number): T | null {
  if (zoom < FIRMS_FROM_ZOOM) return null;
  let nearest: T | null = null;
  let least = Infinity;
  for (const town of towns) {
    const km = kmBetween(centre, town.at);
    if (km < least) {
      nearest = town;
      least = km;
    }
  }
  return nearest;
}
