import { worldPoint, type Place, type Point } from "./mercator";
import type { PlacedFirm } from "./points";
import { spreadMarks } from "./spread";

// Близките фирми се събират в едно кръгче с броя им, за да не се покриват значките. Смята се в
// пиксели на картата, на стъпки от половин приближение: докато човек я мести, групите не подскачат.

export type LocatedFirm = PlacedFirm & { at: Place };

export interface FirmGroup {
  /** Постоянен, докато групите са същите: номерът на първата фирма. */
  key: string;
  firms: LocatedFirm[];
  /** Мястото на първата фирма — там стои кръгчето. */
  at: Place;
}

/** Колко пиксела трябва да са две значки една от друга, за да стоят отделно. */
export const GROUP_RADIUS = 56;

/**
 * Групите при това приближение. alone е отворената фирма: тя никога не се крие в група.
 * Редът е по номер на фирмата, затова едни и същи данни дават едни и същи групи.
 */
export function groupNearby(
  firms: readonly LocatedFirm[],
  zoom: number,
  { radius = GROUP_RADIUS, alone = null }: { radius?: number; alone?: number | null } = {},
): FirmGroup[] {
  const step = Math.floor(zoom * 2) / 2;
  const groups: Array<FirmGroup & { point: Point | null }> = [];
  for (const firm of [...firms].sort((a, b) => a.id - b.id)) {
    const point = firm.id === alone ? null : worldPoint(firm.at, step);
    const near =
      point &&
      groups.find((group) => group.point && Math.hypot(group.point.x - point.x, group.point.y - point.y) < radius);
    if (near) near.firms.push(firm);
    else groups.push({ key: String(firm.id), firms: [firm], at: firm.at, point });
  }
  return groups.map(({ key, firms: members, at }) => ({ key, firms: members, at }));
}

/**
 * Отблизо фирмите на едно и също място (една сграда) се раздалечават една до друга. Връща само
 * преместванията в пиксели, по номер на фирмата.
 */
export function fanOut(firms: readonly LocatedFirm[], zoom: number, spacing: number): Map<number, [number, number]> {
  const own = firms.map((firm) => ({ id: firm.id, ...worldPoint(firm.at, zoom) }));
  const spots = spreadMarks(own, spacing, { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity });
  const moved = new Map<number, [number, number]>();
  for (const mark of own) {
    const spot = spots.get(mark.id)!;
    const x = Math.round(spot.x - mark.x);
    const y = Math.round(spot.y - mark.y);
    if (x !== 0 || y !== 0) moved.set(mark.id, [x, y]);
  }
  return moved;
}
