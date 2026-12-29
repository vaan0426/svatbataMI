import { t } from "@/i18n";
import type { BusinessDetail } from "@/lib/api/types";
import { formatPriceRange } from "@/lib/format";

import { fullAddress, safeHttpUrl, shownVenueFacts } from "../firm/helpers";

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
  is_demo: boolean;
}

export function bubbleDetails(firm: BusinessDetail): MapFirmDetails {
  const range = formatPriceRange(firm.price_from, firm.price_to, firm.currency);
  const cover = shownVenueFacts(firm)?.price;
  return {
    name: firm.name,
    address: fullAddress(firm.address, firm.city.name),
    photo: safeHttpUrl(firm.photos[0]?.image_url ?? firm.cover_photo),
    summary: shortDescription(firm.description),
    price: range ? t("search.card.price", { range }) : cover ? t("map.bubble.cover", { price: cover }) : null,
    is_demo: firm.is_demo,
  };
}
