import { t, tn } from "@/i18n";
import type { BusinessDetail } from "@/lib/api/types";
import { formatNumber, formatPriceRange } from "@/lib/format";

import { fullAddress, safeHttpUrl, shownVenueFacts, type ShownVenueFacts } from "../firm/helpers";

import { shortDescription } from "./summary";

// Какво от страницата на фирмата стига до балончето в браузъра — само това, което то показва.

export interface MapFirmDetails {
  name: string;
  /** Адресът с града накрая; без адрес — само градът. */
  address: string;
  /** Първата снимка на фирмата; null — няма (рисунката на вида, никога чужда снимка). */
  photo: string | null;
  summary: string;
  /** Както на картата в търсенето; null — фирмата не е посочила цена. */
  price: string | null;
  /** Само за ресторант с въведени места, градина или паркинг — както на картата в търсенето. */
  venue: { words: string | null; garden: boolean; parking: boolean } | null;
  is_demo: boolean;
}

export function bubbleDetails(firm: BusinessDetail): MapFirmDetails {
  const range = formatPriceRange(firm.price_from, firm.price_to, firm.currency);
  const facts = shownVenueFacts(firm);
  const cover = facts?.price;
  return {
    name: firm.name,
    address: fullAddress(firm.address, firm.city.name),
    photo: safeHttpUrl(firm.photos[0]?.image_url ?? firm.cover_photo),
    summary: shortDescription(firm.description),
    price: range ? t("search.card.price", { range }) : cover ? t("map.bubble.cover", { price: cover }) : null,
    venue: facts ? venueLine(facts, range !== null) : null,
    is_demo: firm.is_demo,
  };
}

/** Местата и куверта с думи; куверт, който вече стои като цена (няма диапазон), не се повтаря. */
function venueLine(facts: ShownVenueFacts, hasRange: boolean): MapFirmDetails["venue"] {
  const { seatsMin, seatsMax, price, garden, parking } = facts;
  let seats: string | null = null;
  if (seatsMax !== null) {
    seats =
      seatsMin !== null
        ? t("search.card.seatsRange", { min: formatNumber(seatsMin), max: formatNumber(seatsMax) })
        : tn("search.card.seatsUpTo", seatsMax);
  }
  const words = [seats, hasRange && price ? t("search.card.menuPrice", { price }) : null].filter(Boolean).join(" \u00b7 ");
  return words || garden || parking ? { words: words || null, garden, parking } : null;
}
