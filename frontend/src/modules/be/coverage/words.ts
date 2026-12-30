import { t } from "@/i18n";
import type { CoverageScope } from "@/lib/api/types";

// Обхватът с думи. Обикновена функция: вика я и сървърът.

/** „Работи в: София, Пловдив и Варна“ или „Работи в цяла България“. */
export function coverageWords(scope: CoverageScope, towns: readonly string[]): string {
  if (scope === "country") return t("coverage.words.country");
  const last = towns[towns.length - 1] ?? "";
  const names = towns.length > 1 ? t("coverage.words.and", { first: towns.slice(0, -1).join(", "), last }) : last;
  return t("coverage.words.towns", { towns: names });
}
