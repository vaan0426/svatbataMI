import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { ALL_TOWNS } from "@/lib/routes";

import { inCity } from "./filters";

// „Търсене по град“: коя стъпка показва страницата. Без връзка със сървъра, за да се
// проверява с проби. Стъпката идва само от адреса (?city=).

export type ByTownStep =
  /** Градовете — без ?city= и при непознат град в адреса. */
  | { step: "towns"; cities: City[] }
  /** Видовете фирми; city: null — „Всички градове“. */
  | { step: "kinds"; city: City | null }
  /** Списъкът с градовете не се зареди. */
  | { step: "failed" };

/** Градът от адреса: първата стойност, без празното място около нея. */
export function readTown(raw: string | string[] | undefined): string | null {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value ? value : null;
}

export function byTownStep(town: string | null, cities: City[] | null): ByTownStep {
  // „Всички градове“ не пита списъка — видовете се показват и без него.
  if (town === ALL_TOWNS) return { step: "kinds", city: null };
  if (cities === null) return { step: "failed" };
  const city = town === null ? undefined : cities.find((one) => one.slug === town);
  return city ? { step: "kinds", city } : { step: "towns", cities };
}

/** „Изберете град“, „Какво търсите във Варна?“, „Какво търсите?“ — за h1 и за раздела на браузъра. */
export function byTownTitle(step: ByTownStep): string {
  if (step.step !== "kinds") return t("search.byTown.title");
  const what = t("search.byTown.what");
  return `${step.city ? inCity(what, step.city.name) : what}?`;
}
