import { t } from "@/i18n";

// Масата в изречение. Текстовете сами казват „маса“ пред името ѝ, а собственикът често
// пише в полето „Маса 7“ — без това навсякъде излиза думата два пъти.

export type TableTextKey =
  | "res.tables.row"
  | "res.tables.added"
  | "res.tables.editName"
  | "res.tables.deleteName"
  | "res.tables.editTitle"
  | "res.remove.tableTitle";

/** „Маса 7“ → „7“; „Масата на кума“ и „Масаж“ остават както са написани. */
export function shortLabel(label: string): string {
  const leading = new RegExp(`^${t("res.tables.word")}(?:[\\s.:–—-]+|(?=[\\d№#])|$)`, "iu");
  return label.replace(leading, "");
}

export function tableText(key: TableTextKey, label: string): string {
  const name = shortLabel(label);
  if (key === "res.tables.row" && name.toLocaleLowerCase("bg") === t("res.tables.coupleLabel").toLocaleLowerCase("bg")) {
    return name;
  }
  const text = t(key, { label: name });
  // Написано само „Маса“: махаме интервала, останал на мястото на името.
  return name === "" ? text.replace(/\s+(?=[\s?]|$)/g, "") : text;
}
