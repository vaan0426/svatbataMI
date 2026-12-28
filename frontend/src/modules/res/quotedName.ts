import { t } from "@/i18n";

/** Името в кавички — освен когато вече има свои: „Примерен ресторант „Липите““ не се пише. */
export function quotedName(name: string): string {
  return /["„“”«»]/.test(name) ? name : t("res.quoted", { name });
}
