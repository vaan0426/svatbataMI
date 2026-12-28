import "server-only";

import { createHash } from "node:crypto";

import type { VenueDish } from "@/lib/api/venues";

/**
 * Отпечатък на това, за което ресторантът се заявява с „Потвърждавам алергените“: кои ястия
 * има и какви са имената, описанията и алергените им — същото, чиято смяна сваля отметката на
 * сървъра. Редът и частта от менюто не влизат. Страницата го слага във формата, а действието
 * го сравнява с менюто към мига на натискането.
 */
export function dishesFingerprint(dishes: readonly VenueDish[]): string {
  const seen = [...dishes]
    .sort((a, b) => a.id - b.id)
    .map((dish) => [dish.id, dish.name, dish.description, [...dish.allergens].sort()]);
  return createHash("sha256").update(JSON.stringify(seen)).digest("hex");
}
