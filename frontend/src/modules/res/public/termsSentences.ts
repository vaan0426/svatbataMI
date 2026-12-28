import { t, tn } from "@/i18n";
import type { VenueTerms } from "@/lib/api/venues";
import { formatMoney } from "@/lib/format";

/**
 * Условията като кратки изречения за двойките — само за казаното от ресторанта.
 * „Не е посочено“ ("" или null) не дава изречение; не се превръща в „не“.
 */
export function termSentences(terms: VenueTerms, currency: string): string[] {
  const money = (value: string) => formatMoney(value, currency) ?? "";
  const sentences: string[] = [];

  if (terms.own_drinks === "fee") {
    sentences.push(
      terms.corkage_fee !== null && terms.corkage_unit
        ? t(`res.public.corkage.${terms.corkage_unit}`, { amount: money(terms.corkage_fee) })
        : t("res.public.drinks.fee"),
    );
  } else if (terms.own_drinks) {
    sentences.push(t(`res.public.drinks.${terms.own_drinks === "ask" ? "askUs" : terms.own_drinks}`));
  }

  // Таксата е една за тортата и за кетъринга отвън: ако е „срещу такса“ и за двете,
  // сумата се казва веднъж, отделно — да не изглежда, че се плаща два пъти.
  const fee = terms.outside_food_fee;
  const shared = terms.outside_cake === "fee" && terms.outside_catering === "fee";
  for (const [answer, texts] of [
    [terms.outside_cake, "res.public.cake"],
    [terms.outside_catering, "res.public.catering"],
  ] as const) {
    if (!answer) continue;
    if (answer === "fee") {
      sentences.push(fee !== null && !shared ? t(`${texts}.feeAmount`, { amount: money(fee) }) : t(`${texts}.fee`));
    } else {
      sentences.push(t(`${texts}.${answer === "ask" ? "askUs" : answer}`));
    }
  }
  if (shared && fee !== null) sentences.push(t("res.public.foodFee", { amount: money(fee) }));

  if (terms.final_count_days !== null) {
    sentences.push(t("res.public.finalCount", { days: tn("res.count.days", terms.final_count_days) }));
  }
  if (terms.has_kitchen !== null) {
    sentences.push(t(terms.has_kitchen ? "res.public.kitchen" : "res.public.noKitchen"));
  }
  return sentences;
}
