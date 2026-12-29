import type { MapData, MapFirm, MapTown } from "@/lib/api/map";
import { categoryOf, type CategoryKey } from "@/lib/categories";

import { placeOf, type Point } from "./project";

// Кои фирми се показват и как се събират по градове. Без връзка със сървъра.

export interface PlacedTown extends MapTown {
  at: Point;
}

export interface PlacedFirm extends MapFirm {
  /** Видът, както го познава сайтът (непознат ключ → „Други“). */
  kind: CategoryKey;
  /** Точното място в рисунката; null — показва се само по град. */
  at: Point | null;
}

export interface Places {
  towns: PlacedTown[];
  firms: PlacedFirm[];
}

/**
 * Слага градовете и фирмите върху рисунката. Град извън нея (и фирмите му) не може да се
 * нарисува и отпада; фирма без свое място остава — в града си.
 */
export function placeAll(data: MapData): Places {
  const towns = data.cities.flatMap((town) => {
    const at = placeOf(town.latitude, town.longitude);
    return at ? [{ ...town, at }] : [];
  });
  const known = new Set(towns.map((town) => town.slug));
  const firms = data.firms
    .filter((firm) => known.has(firm.city))
    .map((firm) => ({ ...firm, kind: categoryOf(firm.category).key, at: placeOf(firm.latitude, firm.longitude) }));
  return { towns, firms };
}

/** Фирмите от избрания вид и град; null или "" — всички. */
export function selectFirms(firms: readonly PlacedFirm[], kind: string | null, town: string | null): PlacedFirm[] {
  return firms.filter((firm) => (!kind || firm.kind === kind) && (!town || firm.city === town));
}

/** Градовете с поне една от тези фирми и колко са (с тези без точно място). */
export function gatherByTown(
  towns: readonly PlacedTown[],
  firms: readonly PlacedFirm[],
): Array<{ town: PlacedTown; count: number }> {
  const counts = new Map<string, number>();
  for (const firm of firms) counts.set(firm.city, (counts.get(firm.city) ?? 0) + 1);
  return towns.flatMap((town) => {
    const count = counts.get(town.slug);
    return count ? [{ town, count }] : [];
  });
}

/** На точното си място и само по град. */
export function splitByPlace(firms: readonly PlacedFirm[]): {
  exact: Array<PlacedFirm & { at: Point }>;
  byTown: PlacedFirm[];
} {
  const exact: Array<PlacedFirm & { at: Point }> = [];
  const byTown: PlacedFirm[] = [];
  for (const firm of firms) {
    if (firm.at) exact.push({ ...firm, at: firm.at });
    else byTown.push(firm);
  }
  return { exact, byTown };
}
