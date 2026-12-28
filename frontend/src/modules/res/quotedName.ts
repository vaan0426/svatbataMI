import { t } from "@/i18n";

/**
 * Името в кавички — освен когато вече има свои: „Меню „Проба““ не се пише. Всяко име на ресторант,
 * зала, подредба, меню и ястие, което влиза в изречение, минава оттук.
 */
export function quotedName(name: string): string {
  return /["„“”«»]/.test(name) ? name : t("res.quoted", { name });
}
