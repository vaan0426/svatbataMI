import { t } from "@/i18n";
import type { CategoryOption } from "@/lib/api/types";

import type { ModuleCode } from "./modules";

// Видовете фирми (ключовете от GET /api/categories/): етикет на сайта и модулът,
// чийто цвят и икона ги показват. Сървърът вече дава и модула (module), и дали
// видът е отворен (is_open) — в списъците с видове се ползват неговите. Таблицата
// тук остава за местата, които имат само ключа (картата на фирма), и за случая,
// когато сървърът не отговори; тя повтаря тази в backend/apps/directory/modules.py.
// Непознат ключ → „Други“, без грешка.

export const CATEGORY_KEYS = [
  "venue",
  "decor",
  "dj",
  "singer",
  "orchestra",
  "singer_orchestra",
  "host",
  "dress",
  "suit",
  "makeup_hair",
  "manicure",
  "photo",
  "video",
  "gifts",
  "flowers",
  "invitations",
  "agency",
  "catering",
  "cake",
  "transport",
  "winery",
  "drinks_trade",
  "pyro",
  "other",
] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export const CATEGORY_MODULE: Record<CategoryKey, ModuleCode> = {
  venue: "RES",
  decor: "PC",
  dj: "MUZ",
  singer: "MUZ",
  orchestra: "MUZ",
  singer_orchestra: "MUZ",
  host: "MUZ",
  dress: "MAG",
  suit: "MAG",
  makeup_hair: "MAG",
  manicure: "MAG",
  photo: "FV",
  video: "FV",
  gifts: "PC",
  flowers: "PC",
  invitations: "PC",
  agency: "AG",
  catering: "KET",
  cake: "KET",
  transport: "BE",
  winery: "AP",
  drinks_trade: "AP",
  pyro: "AP",
  other: "BE",
};

/** Видовете, които идват затворени: без отговор от сървъра не се показват никъде. */
const CLOSED_BY_DEFAULT: readonly CategoryKey[] = ["winery", "drinks_trade", "pyro"];

export interface Category {
  key: CategoryKey;
  label: string;
  module: ModuleCode;
}

export function isCategoryKey(value: unknown): value is CategoryKey {
  return typeof value === "string" && (CATEGORY_KEYS as readonly string[]).includes(value);
}

/** Видът по ключа от сървъра; непознат → „Други“. */
export function categoryOf(key: string | null | undefined): Category {
  const safe: CategoryKey = isCategoryKey(key) ? key : "other";
  return { key: safe, label: t(`kinds.${safe}`), module: CATEGORY_MODULE[safe] };
}

export function categoryLabel(key: string | null | undefined): string {
  return categoryOf(key).label;
}

/** Всички видове по реда на сървъра, и затворените — не е списък за посетители. */
export function allCategories(): Category[] {
  return CATEGORY_KEYS.map((key) => categoryOf(key));
}

/**
 * Видовете, които една фирма може да избере днес — отворените от отговора на сървъра. Един
 * списък за регистрацията и за „Нова фирма“; тук няма резервен: кой вид е отворен, знае само
 * сървърът.
 */
export function offeredKinds(options: readonly CategoryOption[]): string[] {
  return options.filter((option) => option.is_open).map((option) => option.key);
}

/** Видовете за посетители, когато няма отговор от сървъра: без затворените по начало. */
export function openCategories(): Category[] {
  return allCategories().filter((category) => !CLOSED_BY_DEFAULT.includes(category.key));
}
