import { t } from "@/i18n";

import type { ModuleCode } from "./modules";

// Видовете фирми (ключовете от GET /api/categories/): етикет на сайта и модулът,
// чийто цвят и икона ги показват. Връзката с модула е временна — щом сървърът
// започне да я дава, се ползва неговата. Непознат ключ → „Други“, без грешка.

export const CATEGORY_KEYS = [
  "venue",
  "decor",
  "music",
  "dress",
  "suit",
  "photo",
  "video",
  "gifts",
  "invitations",
  "agency",
  "other",
] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export const CATEGORY_MODULE: Record<CategoryKey, ModuleCode> = {
  venue: "RES",
  decor: "PC",
  music: "DJ",
  dress: "MAG",
  suit: "MAG",
  photo: "FV",
  video: "FV",
  gifts: "PC",
  invitations: "PC",
  agency: "AG",
  other: "BE",
};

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

/** Всички видове по реда на сървъра — за филтри и чипове. */
export function allCategories(): Category[] {
  return CATEGORY_KEYS.map((key) => categoryOf(key));
}
