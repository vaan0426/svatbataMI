import { cache } from "react";

import { getPublicVenueMenus } from "@/lib/api";
import type { PublicMenu } from "@/lib/api/venues";
import type { BusinessPackage } from "@/lib/api/types";
import { parseFirmId } from "@/lib/routes";

import { loadFirm } from "@/modules/be/firm/FirmScreen";
import type { MenusBelow } from "@/modules/be/firm/helpers";

// Кои пакети от страницата на ресторант повтарят менютата под нея (модул RES). Изгледът на
// фирмата (BE) получава само номерата им — пакетите си остават в данните, от тях идват цените.

/**
 * Публичните менюта — една заявка за едно отваряне: по нея се решава и кои пакети да се
 * пропуснат, и какво да се покаже отдолу, така че двете не могат да се разминат.
 */
export const loadPublicMenus = cache((id: number) => getPublicVenueMenus(id));

/** Пакет със същото име и същата цена като някое от менютата; пакет „при запитване“ не повтаря меню. */
export function repeatedPackageIds(
  packages: ReadonlyArray<Pick<BusinessPackage, "id" | "name" | "price">>,
  menus: ReadonlyArray<Pick<PublicMenu, "name" | "price_per_person">>,
): number[] {
  return packages
    .filter((pkg) =>
      // Number(null) е 0 и би „повторил“ безплатно меню.
      pkg.price !== null &&
      menus.some(
        (menu) => menu.name.trim() === pkg.name.trim() && Number(menu.price_per_person) === Number(pkg.price),
      ),
    )
    .map((pkg) => pkg.id);
}

/** null: не е ресторант или под страницата няма менюта — пакетите се показват както са. */
export async function menusBelow(rawId: string): Promise<MenusBelow | null> {
  const id = parseFirmId(rawId);
  if (id === null) return null;
  const firm = await loadFirm(id);
  if (!firm.ok || firm.data.category !== "venue") return null;
  const menus = await loadPublicMenus(id);
  if (!menus.ok || menus.data.length === 0) return null;
  return { repeatedPackageIds: repeatedPackageIds(firm.data.packages, menus.data) };
}
