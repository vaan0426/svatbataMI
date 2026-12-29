import type { MeBusiness, MeUser } from "@/lib/api/types";

import { categoryOf, isCategoryKey } from "./categories";
import { FIRM_MODULES, type ModuleCode } from "./modules";

// Темите по роли (модул FE — дизайнът). Тук е кой коя тема получава след вход; цветовете
// са в src/app/globals.css (блоковете [data-theme]), имената — в речника (look.themes), а
// мострите — на /vizia. Темата на фирмен модул носи съкращението му с малки букви, затова
// списъкът идва от modules.ts и не се пише на ръка.

/** "couple" — младоженци, помощници, гости (основната, без атрибут); "firm" — друга фирма; "team" — екипът. */
export type ThemeKey = "couple" | Lowercase<Exclude<ModuleCode, "FE" | "BE" | "MG">> | "firm" | "team";

/** Темата на един модул: фирмените модули имат своя; общите (транспорт, „Други“) — "firm". */
export function themeOfModule(module: ModuleCode): ThemeKey {
  return FIRM_MODULES.includes(module) ? (module.toLowerCase() as ThemeKey) : "firm";
}

export const THEME_KEYS: readonly ThemeKey[] = ["couple", ...FIRM_MODULES.map(themeOfModule), "firm", "team"];

/** Нужното от GET /api/auth/me/ (MeResponse и Session минават направо). */
export interface ThemeSubject {
  user: Pick<MeUser, "is_staff" | "role" | "account_kind" | "firm_kind">;
  businesses: ReadonlyArray<Pick<MeBusiness, "category">>;
}

/** Темата на влезлия човек. */
export function themeFor({ user, businesses }: ThemeSubject): ThemeKey {
  if (user.is_staff || user.role === "admin") return "team";
  const firm = businesses[0];
  // Фирмата решава по вида на първата си фирма; непознат вид → „Други“ → "firm".
  if (firm) return themeOfModule(categoryOf(firm.category).module);
  if (user.account_kind === "business") {
    // Профил за фирма, по който още няма фирма: по казаното при регистрацията — видът, а
    // без него общата подсказка.
    if (isCategoryKey(user.firm_kind)) return themeOfModule(categoryOf(user.firm_kind).module);
    if (user.role === "venue") return themeOfModule("RES");
    if (user.role === "agency") return themeOfModule("AG");
    return "firm";
  }
  return "couple";
}
